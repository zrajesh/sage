/**
 * Background agent runs paused for an approval (task 4.1; ADR-054). Real Postgres and the real
 * tool executor; the model is simulated and the one tool is synthetic.
 */
import postgres from "postgres";
import * as z from "zod/mini";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { decideApproval } from "@/server/modules/approvals/service";
import { createPostgresExecutor, createRegistry, defineTool } from "@/server/modules/tools/service";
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
import { createAgentRunHandler } from "@/workflows/agent-run";
import { ANSWER, ASK_TOOL } from "../helpers/agent-run-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const idle: WorkflowHandler = () => Promise.resolve();
const MINUTE_MS = 60 * 1000;

/** A sensitive read: always needs the owner's approval. Counts its runs. */
let lookups = 0;
const lookup = defineTool({
  id: "lookup",
  version: 1,
  description: "Looks up a synthetic private record.",
  input: z.object({ q: z.string() }),
  output: z.object({ found: z.number() }),
  risk: "sensitive",
  permission: "lookup:write",
  retry: { attempts: 1 },
  idempotency: "required",
  audit: "action",
  timeoutMs: 1000,
  outputTrust: "trusted",
  hasEgress: false,
  effect: "none",
  execute: () => {
    lookups += 1;
    return Promise.resolve({ found: 1 });
  },
});
const executor = createPostgresExecutor({ db: sql, registry: createRegistry([lookup]) });

function dispatch(outcomes: RouteOutcome[]) {
  let calls = 0;
  const agentRun = createAgentRunHandler({
    db: sql,
    tools: [{ name: "lookup", description: "Look up a record.", parameters: {} }],
    generate: () => {
      const next = outcomes[calls];
      calls += 1;
      return next === undefined
        ? Promise.reject(new Error("script exhausted"))
        : Promise.resolve(next);
    },
    executeTool: (call) => executor.execute(call),
  });
  return dispatchDue(sql, {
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

async function start(): Promise<string> {
  return await as((tx) =>
    startBackgroundRun(tx, {
      userId: owner,
      messages: [{ role: "user", content: "Look up my synthetic record." }],
      explicitRequest: true,
    }),
  );
}

const runOf = async (runId: string) =>
  (
    await as((tx) => tx<{ status: string }[]>`select status from agent_runs where id = ${runId}`)
  )[0];
const requestsOf = (runId: string) =>
  as(
    (tx) => tx<{ id: string; status: string }[]>`
    select id, status from approval_requests where run_id = ${runId} order by created_at`,
  );
const workOf = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ status: string; next_attempt_at: Date }[]>`
      select status, next_attempt_at from workflow_records where subject_id = ${runId}`,
    )
  )[0];
const toolSteps = (runId: string) =>
  as(
    (tx) => tx<{ status: string; content: { outcome: string } }[]>`
    select status, content from agent_steps where run_id = ${runId} and kind = 'tool' order by sequence`,
  );

async function decide(runId: string, decision: "approved" | "rejected"): Promise<boolean> {
  const [request] = await requestsOf(runId);
  return await as(async (tx) => {
    await decideApproval(tx, { id: request?.id ?? "", decision, now: new Date() });
    return await wakeWorkflow(tx, { kind: "agent_run", subjectId: runId });
  });
}

async function pausedRun(): Promise<string> {
  const runId = await start();
  await dispatch([ASK_TOOL]);
  return runId;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9801', 'sim')`);
});
beforeEach(async () => {
  lookups = 0;
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from approval_requests`);
  await as((tx) => tx`delete from agent_runs`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("background runs paused for an approval", () => {
  it("records one request and waits until it expires, using no attempt", async () => {
    const runId = await pausedRun();
    expect(await runOf(runId)).toMatchObject({ status: "awaiting_approval" });
    expect(await requestsOf(runId)).toMatchObject([{ status: "pending" }]);
    const { status, next_attempt_at: nextAt } = (await workOf(runId)) ?? {};
    expect(status).toBe("queued");
    expect(nextAt?.getTime()).toBeGreaterThan(Date.now() + 14 * MINUTE_MS);
    expect(lookups).toBe(0);
  });

  it("asks only once while the request is still pending", async () => {
    const runId = await pausedRun();
    await as(
      (tx) => tx`update workflow_records set next_attempt_at = now() where subject_id = ${runId}`,
    );
    await dispatch([]);
    expect(await runOf(runId)).toMatchObject({ status: "awaiting_approval" });
    expect(await requestsOf(runId)).toHaveLength(1);
  });

  it("runs the action once when approved, woken at once, and completes", async () => {
    const runId = await pausedRun();
    expect(await decide(runId, "approved")).toBe(true);
    const { succeeded } = await dispatch([ANSWER]);
    expect(succeeded).toBe(1);
    expect(lookups).toBe(1);
    expect(await runOf(runId)).toMatchObject({ status: "completed" });
    expect(await requestsOf(runId)).toMatchObject([{ status: "consumed" }]);
    const steps = await toolSteps(runId);
    expect(steps.map(({ content }) => content.outcome)).toEqual(["needs_approval", "ok"]);
  });

  it("goes on without the action when rejected, and the step says denied", async () => {
    const runId = await pausedRun();
    await decide(runId, "rejected");
    await dispatch([ANSWER]);
    expect(lookups).toBe(0);
    expect(await runOf(runId)).toMatchObject({ status: "completed" });
    const steps = await toolSteps(runId);
    expect(steps.map(({ content }) => content.outcome)).toEqual(["needs_approval", "denied"]);
  });

  it("treats a request that ran out of time as denied", async () => {
    const runId = await pausedRun();
    await as(
      (tx) =>
        tx`update approval_requests set expires_at = now() - interval '1 second' where run_id = ${runId}`,
    );
    await as(
      (tx) => tx`update workflow_records set next_attempt_at = now() where subject_id = ${runId}`,
    );
    await dispatch([ANSWER]);
    expect(lookups).toBe(0);
    expect(await runOf(runId)).toMatchObject({ status: "completed" });
  });
});
