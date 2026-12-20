/**
 * Dead-letter retries of background agent runs (task 9.8, B2; ADR-160). Real Postgres; the model
 * and the tools are simulated at their ports. A retry must reopen the run its work failed, so the
 * retried work continues it, and must be refused when the run cannot continue.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startBackgroundRun } from "@/server/modules/usage/service";
import {
  dispatchDue,
  retryDeadLetter,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createAgentRunHandler, type AgentRunDeps } from "@/workflows/agent-run";
import { agentRunRetried } from "@/workflows/retried";
import { ANSWER, ASK_TOOL, LOOKUP_TOOL, simulate } from "../helpers/agent-run-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const idle: WorkflowHandler = () => Promise.resolve();
const onRetry = { agent_run: agentRunRetried };

function dispatch(deps: Omit<AgentRunDeps, "db" | "tools">) {
  const agentRun = createAgentRunHandler({ db: sql, tools: [LOOKUP_TOOL], ...deps });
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

/** Starts a run whose work has one attempt, so one failure sends it to the dead-letter list. */
async function startOneShot(conversationId?: string): Promise<string> {
  const runId = await as((tx) =>
    startBackgroundRun(tx, {
      userId: owner,
      ...(conversationId === undefined ? {} : { conversationId }),
      messages: [{ role: "user", content: "Look this up." }],
    }),
  );
  await as((tx) => tx`update workflow_records set max_attempts = 1 where subject_id = ${runId}`);
  return runId;
}

/** Fails the run's only attempt and returns its dead-letter item's id. */
async function failToDeadLetter(runId: string): Promise<string> {
  await dispatch(simulate([ASK_TOOL], () => Promise.reject(new Error("connection reset"))).ports);
  const [row] = await as(
    (tx) => tx<{ id: string }[]>`
      select id from workflow_records where subject_id = ${runId} and status = 'dead'`,
  );
  if (row === undefined) throw new Error("no dead-letter item");
  return row.id;
}

async function runOf(runId: string) {
  const [row] = await as(
    (tx) => tx<{ status: string; error_code: string | null }[]>`
      select status, error_code from agent_runs where id = ${runId}`,
  );
  return row;
}

async function workOf(runId: string) {
  const [row] = await as(
    (tx) => tx<{ status: string; attempts: number }[]>`
      select status, attempts from workflow_records where subject_id = ${runId}`,
  );
  return row;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9611', 'sim')`);
});
beforeEach(async () => {
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from agent_runs`);
  await as((tx) => tx`delete from conversations`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("dead-letter retry of agent runs", () => {
  it("continues the failed run from its checkpoint", async () => {
    const runId = await startOneShot();
    const id = await failToDeadLetter(runId);
    expect(await runOf(runId)).toMatchObject({ status: "failed", error_code: "retries_exhausted" });

    await as((tx) => retryDeadLetter(tx, { id, onRetry }));
    expect(await runOf(runId)).toMatchObject({ status: "queued", error_code: null });
    const { ports, modelCalls } = simulate([ANSWER]);
    const { succeeded } = await dispatch(ports);
    expect(succeeded).toBe(1);
    expect(modelCalls).toHaveLength(1);
    expect(await runOf(runId)).toMatchObject({ status: "completed" });
    expect(await workOf(runId)).toMatchObject({ status: "succeeded", attempts: 1 });
  });

  it("refuses once a newer run answers the same chat, and keeps the item", async () => {
    const conversationId = uuidv7();
    await as(
      (tx) => tx`insert into conversations (id, user_id) values (${conversationId}, ${owner})`,
    );
    const runId = await startOneShot(conversationId);
    const id = await failToDeadLetter(runId);
    await startOneShot(conversationId);

    await expect(as((tx) => retryDeadLetter(tx, { id, onRetry }))).rejects.toMatchObject({
      status: 409,
      code: "not_retryable",
    });
    expect(await runOf(runId)).toMatchObject({ status: "failed", error_code: "retries_exhausted" });
    expect(await workOf(runId)).toMatchObject({ status: "dead" });
  });

  it("refuses a run that ended another way", async () => {
    const runId = await startOneShot();
    const id = await failToDeadLetter(runId);
    await as((tx) => tx`update agent_runs set error_code = 'limit_wall_time' where id = ${runId}`);
    await expect(as((tx) => retryDeadLetter(tx, { id, onRetry }))).rejects.toMatchObject({
      status: 409,
    });
    expect(await workOf(runId)).toMatchObject({ status: "dead" });
  });
});
