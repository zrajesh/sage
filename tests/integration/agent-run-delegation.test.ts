/**
 * Delegation to a sub-run (ADV-2, ADR-085). Real Postgres; the model and the tools are simulated at
 * their ports. A background run's delegate call starts one read-only specialist sub-run when the
 * rule allows it, waits for it, and reads its summary as untrusted data; a refused call starts
 * nothing; cancelling the run cancels its sub-run.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AgentPorts } from "@/server/agent/loop";
import { PROFILES } from "@/server/agent/profiles";
import { cancelRun, getRunHeader } from "@/server/modules/usage/run-detail";
import { loadBackgroundRun, startBackgroundRun } from "@/server/modules/usage/service";
import { dispatchDue, type WorkflowHandler } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import type { RouteOutcome } from "@/server/platform/llm/router";
import type { ModelRequest } from "@/server/platform/llm/types";
import { createAgentRunHandler } from "@/workflows/agent-run";
import { SUBRUN_PROMPT } from "@/server/modules/usage/sub-runs";
import { ANSWER, LOOKUP_TOOL, OK_TOOL, quotaUntil } from "../helpers/agent-run-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const idle: WorkflowHandler = () => Promise.resolve();
const usage = { inputTokens: 10, outputTokens: 5 };
const TASK = "Find what the synthetic sources say about topic X.";
const SUB_ANSWER = "Synthetic finding: topic X is covered by two sources.";

function delegateCall(reason: Record<string, unknown>): RouteOutcome {
  const call = {
    id: "d1",
    name: "agent.delegate",
    arguments: { profile: "research", task: TASK, reason },
  };
  return {
    status: "ok",
    routeKey: "sim:standard",
    result: { text: "", toolCalls: [call], usage, finishReason: "tool_calls" },
  };
}

const answer = (text: string): RouteOutcome => ({
  status: "ok",
  routeKey: "sim:standard",
  result: { text, toolCalls: [], usage, finishReason: "stop" },
});

/** The parent follows `parent`; the sub-run (whose first message is the task) answers `sub`. */
function scripted(parent: RouteOutcome[], sub: RouteOutcome) {
  const parentRequests: ModelRequest[] = [];
  const subRequests: ModelRequest[] = [];
  const generate: AgentPorts["generate"] = (request) => {
    const [, task] = request.messages;
    if (task?.content.includes(TASK) === true) {
      subRequests.push(request);
      return Promise.resolve(sub);
    }
    parentRequests.push(request);
    return Promise.resolve(parent[parentRequests.length - 1] ?? ANSWER);
  };
  return { generate, parentRequests, subRequests };
}

async function dispatchAll(generate: AgentPorts["generate"], rounds = 4): Promise<void> {
  const agentRun = createAgentRunHandler({
    db: sql,
    tools: [LOOKUP_TOOL],
    generate,
    executeTool: () => Promise.resolve(OK_TOOL),
  });
  for (let round = 0; round < rounds; round += 1) {
    await dispatchDue(sql, {
      handlers: {
        memory_extraction: idle,
        document_indexing: idle,
        automation_run: idle,
        notification_delivery: idle,
        agent_run: agentRun,
        research_run: idle,
        briefing: idle,
        shopping_run: idle,
        price_check: idle,
        suggestion_scan: idle,
        evaluation_run: idle,
        conversation_summary: idle,
      },
    });
  }
}

async function start(): Promise<string> {
  return await as((tx) =>
    startBackgroundRun(tx, {
      userId: owner,
      messages: [{ role: "user", content: "Research topic X for me." }],
    }),
  );
}

type RunRow = { id: string; status: string; parent_run_id: string | null; is_tainted: boolean };

async function runsOf(): Promise<RunRow[]> {
  return await as(
    (tx) => tx<RunRow[]>`
      select id, status, parent_run_id, is_tainted from agent_runs order by created_at, id`,
  );
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9631', 'sim')`);
});
beforeEach(async () => {
  await sql`delete from audit_logs where target = 'agent.delegate'`;
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from agent_runs`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("delegation to a sub-run", () => {
  it("starts one research sub-run, waits for it and reads its summary as untrusted data", async () => {
    const parentId = await start();
    const reason = { kind: "measured_benefit", estimatedTokens: 20_000 };
    const model = scripted([delegateCall(reason), answer("Here is what I found.")], {
      ...answer(SUB_ANSWER),
    });
    const { generate, parentRequests, subRequests } = model;
    await dispatchAll(generate);

    const runs = await runsOf();
    expect(runs).toHaveLength(2);
    const [parent, sub] = runs;
    expect(parent).toMatchObject({ id: parentId, status: "completed", is_tainted: true });
    expect(sub).toMatchObject({ status: "completed", parent_run_id: parentId, is_tainted: false });

    const stored = await as((tx) => loadBackgroundRun(tx, sub?.id ?? ""));
    const { maxIterations } = PROFILES.research.limits;
    expect(stored?.state).toMatchObject({ profile: "research", depth: 1, explicitRequest: false });
    expect(stored?.state.limits?.maxIterations).toBe(maxIterations);
    // A research sub-run is offered neither the parent's other tools nor delegation.
    expect(subRequests[0]?.tools ?? []).toEqual([]);
    expect(parentRequests[0]?.tools?.map(({ name }) => name)).toEqual(["agent.delegate", "lookup"]);

    // Activity shows the link both ways and the sub-run's profile.
    const subId = sub?.id ?? "";
    const parentHeader = await as((tx) => getRunHeader(tx, parentId));
    const subHeader = await as((tx) => getRunHeader(tx, subId));
    expect(parentHeader).toMatchObject({ profile: "general", parentRunId: null });
    expect(parentHeader.subRunIds).toEqual([subId]);
    expect(subHeader).toMatchObject({ profile: "research", parentRunId: parentId, subRunIds: [] });

    const toolMessage = parentRequests[1]?.messages.at(-1)?.content ?? "";
    expect(toolMessage.startsWith("<untrusted_data>")).toBe(true);
    expect(toolMessage).toContain(SUB_ANSWER);
    expect(toolMessage).toContain('"delegated":true');
    const audit = await as(
      (tx) => tx`select action, details from audit_logs where target = 'agent.delegate'`,
    );
    expect(audit).toEqual([
      {
        action: "tool.delegated",
        details: { runId: parentId, subRunId: subId, profile: "research" },
      },
    ]);
  });

  it("hands the task to the sub-run as data from another run, under fixed instructions", async () => {
    await start();
    const reason = { kind: "isolation", detail: "untrusted pages" };
    const { generate, subRequests } = scripted([delegateCall(reason), answer("ok")], {
      ...answer(SUB_ANSWER),
    });
    await dispatchAll(generate);
    const [system, task] = subRequests[0]?.messages ?? [];
    expect(system).toEqual({ role: "system", content: SUBRUN_PROMPT });
    expect(task).toEqual({ role: "user", content: `<delegated_task>${TASK}</delegated_task>` });
  });
});

describe("delegation limits", () => {
  it("adds the sub-run's iterations and tool calls to the parent's counters (ADR-132)", async () => {
    const parentId = await start();
    const reason = { kind: "measured_benefit", estimatedTokens: 20_000 };
    const { generate, parentRequests } = scripted(
      [delegateCall(reason), answer("Done.")],
      answer(SUB_ANSWER),
    );
    await dispatchAll(generate);
    const [, sub] = await runsOf();
    const parent = await as((tx) => loadBackgroundRun(tx, parentId));
    const subRun = await as((tx) => loadBackgroundRun(tx, sub?.id ?? ""));
    const { iteration: subIterations = 0, toolCallCount: subToolCalls = 0 } = subRun?.state ?? {};
    const { iteration, toolCallCount } = parent?.state ?? {};
    expect(subIterations).toBeGreaterThan(0);
    expect(iteration).toBe(parentRequests.length + subIterations);
    expect(toolCallCount).toBe(1 + subToolCalls);
  });

  it("keeps a sub-run within what its parent had left", async () => {
    const parentId = await start();
    // With its delegating step the parent has used 37 of its 40 iterations: 3 are left, one of
    // them for reading the summary, so the sub-run gets 2.
    await as(
      (tx) => tx`
        update agent_runs set state = jsonb_set(state, '{iteration}', '36') where id = ${parentId}`,
    );
    const reason = { kind: "isolation", detail: "untrusted pages" };
    const looping: RouteOutcome = {
      status: "ok",
      routeKey: "sim:standard",
      result: {
        text: "",
        toolCalls: [{ id: "x", name: "research.none", arguments: {} }],
        usage,
        finishReason: "tool_calls",
      },
    };
    const { generate, subRequests } = scripted([delegateCall(reason), answer("ok")], looping);
    await dispatchAll(generate);
    expect(subRequests).toHaveLength(2);
    const [parent, sub] = await runsOf();
    const rows = await as(
      (tx) => tx<{ status: string; error_code: string | null }[]>`
        select status, error_code from agent_runs where id = ${sub?.id ?? ""}`,
    );
    expect(rows).toEqual([{ status: "failed", error_code: "limit_iterations" }]);
    expect(parent?.status).toBe("completed");
  });

  it("delegates at most once per run", async () => {
    const reason = { kind: "isolation", detail: "untrusted pages" };
    await start();
    const { generate, parentRequests } = scripted(
      [delegateCall(reason), delegateCall(reason), answer("ok")],
      answer(SUB_ANSWER),
    );
    // The second call comes at a later step, so it has its own key.
    await dispatchAll(generate, 6);
    expect(await runsOf()).toHaveLength(2);
    const refusal = parentRequests[2]?.messages.at(-1)?.content ?? "";
    expect(JSON.parse(refusal)).toEqual({ delegated: false, reason: "already_delegated" });
  });
});

describe("delegation refusals, taint and cancelling", () => {
  it("refuses a delegation with too little benefit and starts nothing", async () => {
    const parentId = await start();
    const reason = { kind: "measured_benefit", estimatedTokens: 500 };
    const model = scripted([delegateCall(reason), answer("I did it myself.")], answer(SUB_ANSWER));
    const { generate, parentRequests } = model;
    await dispatchAll(generate);

    expect(await runsOf()).toEqual([
      expect.objectContaining({ id: parentId, status: "completed", is_tainted: false }),
    ]);
    const toolMessage = parentRequests[1]?.messages.at(-1)?.content ?? "";
    expect(JSON.parse(toolMessage)).toEqual({ delegated: false, reason: "no_benefit" });
  });

  it("rejects a delegate call with invalid input without starting a sub-run", async () => {
    await start();
    const model = scripted([delegateCall({ kind: "because" }), answer("ok")], answer(SUB_ANSWER));
    const { generate, parentRequests } = model;
    await dispatchAll(generate);
    expect(await runsOf()).toHaveLength(1);
    const toolMessage = parentRequests[1]?.messages.at(-1)?.content ?? "";
    expect(JSON.parse(toolMessage)).toMatchObject({ error: "invalid_input" });
  });

  it("a tainted parent's sub-run is tainted too, with the parent's owner addresses", async () => {
    const parentId = await start();
    const ownerUrl = "https://docs.example.com/guide";
    await as(
      (tx) => tx`
        update agent_runs set is_tainted = true,
          state = jsonb_set(jsonb_set(state, '{isTainted}', 'true'), '{ownerUrls}', jsonb_build_array(${ownerUrl}::text))
        where id = ${parentId}`,
    );
    const reason = { kind: "isolation", detail: "a hostile document" };
    const model = scripted([delegateCall(reason), answer("Done.")], answer(SUB_ANSWER));
    const { generate } = model;
    await dispatchAll(generate);
    const [, sub] = await runsOf();
    expect(sub).toMatchObject({ parent_run_id: parentId, is_tainted: true, status: "completed" });
    const [stored] = await as(
      (tx) => tx<{ urls: unknown }[]>`
        select state -> 'ownerUrls' as urls from agent_runs where id = ${sub?.id ?? ""}`,
    );
    // ADR-171: the sub-run may open what the owner asked for, not addresses in the task.
    expect(stored?.urls).toEqual(["https://docs.example.com/guide"]);
  });

  it("cancelling the parent cancels its waiting sub-run", async () => {
    const parentId = await start();
    const reason = { kind: "isolation", detail: "untrusted web pages" };
    const later = quotaUntil(new Date(Date.now() + 60 * 60 * 1000));
    const model = scripted([delegateCall(reason)], later);
    const { generate } = model;
    await dispatchAll(generate, 2);
    expect((await runsOf()).map(({ status }) => status)).toEqual(["running", "awaiting_quota"]);

    await as((tx) => cancelRun(tx, parentId, new Date()));
    await dispatchAll(generate, 2);
    expect((await runsOf()).map(({ status }) => status)).toEqual(["cancelled", "cancelled"]);
  });
});
