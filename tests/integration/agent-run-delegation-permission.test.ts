/**
 * The owner's mode for the delegate tool (TOOL-3, ADV-2; ADR-135). Real Postgres; the model is
 * simulated at its port. Off: the tool is not offered and a call anyway starts nothing. Ask every
 * time: the run waits for an approval card; approving starts the sub-run, rejecting goes on without.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AgentPorts } from "@/server/agent/loop";
import { decideApproval, listPendingApprovals } from "@/server/modules/approvals/service";
import { DELEGATE_CATALOG_TOOL } from "@/server/modules/sandbox/tool-catalog";
import { setToolMode } from "@/server/modules/tools/service";
import { startBackgroundRun } from "@/server/modules/usage/service";
import {
  dispatchDue,
  wakeWorkflow,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import type { RouteOutcome } from "@/server/platform/llm/router";
import type { ModelRequest } from "@/server/platform/llm/types";
import { createAgentRunHandler } from "@/workflows/agent-run";
import { LOOKUP_TOOL, OK_TOOL } from "../helpers/agent-run-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const idle: WorkflowHandler = () => Promise.resolve();
const usage = { inputTokens: 10, outputTokens: 5 };
const TASK = "Summarise what the synthetic sources say about topic Y.";

const delegateCall: RouteOutcome = {
  status: "ok",
  routeKey: "sim:standard",
  result: {
    text: "",
    toolCalls: [
      {
        id: "d1",
        name: "agent.delegate",
        arguments: {
          profile: "research",
          task: TASK,
          reason: { kind: "measured_benefit", estimatedTokens: 20_000 },
        },
      },
    ],
    usage,
    finishReason: "tool_calls",
  },
};

const answer = (text: string): RouteOutcome => ({
  status: "ok",
  routeKey: "sim:standard",
  result: { text, toolCalls: [], usage, finishReason: "stop" },
});

/** The parent always asks to delegate until it has a tool result; the sub-run answers at once. */
function scripted() {
  const parentRequests: ModelRequest[] = [];
  const generate: AgentPorts["generate"] = (request) => {
    const [, task] = request.messages;
    if (task?.content.includes(TASK) === true) {
      return Promise.resolve(answer("Synthetic finding about topic Y."));
    }
    parentRequests.push(request);
    const hasResult = request.messages.some(({ role }) => role === "tool");
    return Promise.resolve(hasResult ? answer("Done.") : delegateCall);
  };
  return { generate, parentRequests };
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
      messages: [{ role: "user", content: "Research topic Y for me." }],
    }),
  );
}

const setMode = (mode: "off" | "ask" | "allow") =>
  as((tx) => setToolMode(tx, { userId: owner, tool: DELEGATE_CATALOG_TOOL, mode }));

type RunRow = { id: string; status: string; parent_run_id: string | null };

const runsOf = () =>
  as(
    (tx) => tx<RunRow[]>`select id, status, parent_run_id from agent_runs order by created_at, id`,
  );

async function decide(decision: "approved" | "rejected"): Promise<void> {
  await as(async (tx) => {
    const [pending] = await listPendingApprovals(tx, new Date());
    const runId = await decideApproval(tx, { id: pending?.id ?? "", decision, now: new Date() });
    await wakeWorkflow(tx, { kind: "agent_run", subjectId: runId });
  });
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9632', 'sim')`);
});
beforeEach(async () => {
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from approval_requests`);
  await as((tx) => tx`delete from agent_runs`);
  await setMode("allow");
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("delegate tool switched off", () => {
  it("is not offered, and a call made anyway starts no sub-run", async () => {
    await setMode("off");
    const parentId = await start();
    const { generate, parentRequests } = scripted();
    await dispatchAll(generate);
    expect(parentRequests[0]?.tools?.map(({ name }) => name)).toEqual(["lookup"]);
    const runs = await runsOf();
    expect(runs).toEqual([{ id: parentId, status: "completed", parent_run_id: null }]);
  });
});

describe("delegate tool set to ask every time", () => {
  it("waits for an approval card and starts the sub-run once approved", async () => {
    await setMode("ask");
    const parentId = await start();
    const { generate } = scripted();
    await dispatchAll(generate);
    expect(await runsOf()).toEqual([
      { id: parentId, status: "awaiting_approval", parent_run_id: null },
    ]);
    const [pending] = await as((tx) => listPendingApprovals(tx, new Date()));
    expect(pending).toMatchObject({ runId: parentId, toolId: "agent.delegate", risk: "read" });
    expect(pending?.input).toMatchObject({ profile: "research", task: TASK });

    await decide("approved");
    await dispatchAll(generate, 6);
    const runs = await runsOf();
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({ id: parentId, status: "completed" });
    expect(runs[1]).toMatchObject({ status: "completed", parent_run_id: parentId });
    const consumed = await as(
      (tx) => tx`select status from approval_requests where run_id = ${parentId}`,
    );
    expect(consumed).toEqual([{ status: "consumed" }]);
  });

  it("goes on without a sub-run when the owner rejects", async () => {
    await setMode("ask");
    const parentId = await start();
    const { generate } = scripted();
    await dispatchAll(generate);
    await decide("rejected");
    await dispatchAll(generate, 6);
    expect(await runsOf()).toEqual([{ id: parentId, status: "completed", parent_run_id: null }]);
  });
});
