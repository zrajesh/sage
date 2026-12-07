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
    const [first] = request.messages;
    if (first?.content === TASK) {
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
    expect(parentRequests[0]?.tools?.map(({ name }) => name)).toEqual(["lookup", "agent.delegate"]);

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
  });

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

  it("a tainted parent's sub-run is tainted too", async () => {
    const parentId = await start();
    await as(
      (tx) => tx`
        update agent_runs set is_tainted = true, state = jsonb_set(state, '{isTainted}', 'true')
        where id = ${parentId}`,
    );
    const reason = { kind: "isolation", detail: "a hostile document" };
    const model = scripted([delegateCall(reason), answer("Done.")], answer(SUB_ANSWER));
    const { generate } = model;
    await dispatchAll(generate);
    const [, sub] = await runsOf();
    expect(sub).toMatchObject({ parent_run_id: parentId, is_tainted: true, status: "completed" });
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
