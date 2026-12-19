/**
 * Background agent runs whose worker stopped, and the owner's Cancel (task 4.7 findings 1b and 4;
 * ADR-052, ADR-054). Real Postgres and the real tool executor; the model is simulated.
 */
import postgres from "postgres";
import * as z from "zod/mini";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPostgresExecutor, createRegistry, defineTool } from "@/server/modules/tools/service";
import { cancelRun } from "@/server/modules/usage/run-detail";
import { startBackgroundRun } from "@/server/modules/usage/service";
import { dispatchDue, type WorkflowHandler } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createAgentRunHandler } from "@/workflows/agent-run";
import { WORKFLOW_BURIED_HANDLERS } from "@/workflows/dispatcher";
import { ANSWER, ASK_TOOL, simulate } from "../helpers/agent-run-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const idle: WorkflowHandler = () => Promise.resolve();

/** A sensitive read: always needs the owner's approval. */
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
  execute: () => Promise.resolve({ found: 1 }),
});
const executor = createPostgresExecutor({ db: sql, registry: createRegistry([lookup]) });

function dispatch(ports: ReturnType<typeof simulate>["ports"]) {
  const { generate } = ports;
  const agentRun = createAgentRunHandler({
    db: sql,
    tools: [{ name: "lookup", description: "Look up a record.", parameters: {} }],
    generate,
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
    onBuried: WORKFLOW_BURIED_HANDLERS,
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

/** Stands in for a worker that stopped mid-run: the run says running, its lease has lapsed. */
async function strand(runId: string, attemptsLeft: number): Promise<void> {
  await as(async (tx) => {
    await tx`update agent_runs set status = 'running' where id = ${runId}`;
    await tx`
      update workflow_records
      set status = 'running', attempts = max_attempts - ${attemptsLeft},
          lease_until = now() - interval '1 second'
      where subject_id = ${runId}`;
  });
}

const runOf = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ status: string; error_code: string | null }[]>`
      select status, error_code from agent_runs where id = ${runId}`,
    )
  )[0];
const workOf = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ status: string; last_error_code: string | null }[]>`
      select status, last_error_code from workflow_records where subject_id = ${runId}`,
    )
  )[0];
const requestStatuses = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ status: string }[]>`
      select status from approval_requests where run_id = ${runId}`,
    )
  ).map(({ status }) => status);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9901', 'sim')`);
});
beforeEach(async () => {
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from approval_requests`);
  await as((tx) => tx`delete from agent_runs`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("a run whose last worker stopped", () => {
  it("fails with lease_expired instead of staying running", async () => {
    const runId = await start();
    await strand(runId, 0);
    const { ports, modelCalls } = simulate([ANSWER]);
    const { dead } = await dispatch(ports);
    expect(dead).toBe(1);
    expect(modelCalls).toHaveLength(0);
    expect(await workOf(runId)).toMatchObject({ status: "dead", last_error_code: "lease_expired" });
    expect(await runOf(runId)).toMatchObject({ status: "failed", error_code: "lease_expired" });
  });

  it("ends as cancelled when the owner had asked to cancel it", async () => {
    const runId = await start();
    await strand(runId, 0);
    await as((tx) => cancelRun(tx, runId, new Date()));
    await dispatch(simulate([ANSWER]).ports);
    expect(await runOf(runId)).toMatchObject({ status: "cancelled", error_code: null });
  });
});

describe("Cancel", () => {
  it("settles a running run with no live worker at the next dispatch, asking no model", async () => {
    const runId = await start();
    await strand(runId, 2);
    await as((tx) => cancelRun(tx, runId, new Date()));
    expect(await runOf(runId)).toMatchObject({ status: "running" });
    const { ports, modelCalls } = simulate([ANSWER]);
    await dispatch(ports);
    expect(modelCalls).toHaveLength(0);
    expect(await runOf(runId)).toMatchObject({ status: "cancelled" });
  });

  it("ends a run waiting for an approval at once and closes its request", async () => {
    const runId = await start();
    await dispatch(simulate([ASK_TOOL]).ports);
    expect(await runOf(runId)).toMatchObject({ status: "awaiting_approval" });
    expect(await requestStatuses(runId)).toEqual(["pending"]);

    await as((tx) => cancelRun(tx, runId, new Date()));
    expect(await runOf(runId)).toMatchObject({ status: "cancelled" });
    expect(await requestStatuses(runId)).toEqual(["expired"]);

    // The waiting work was made due and finds the run ended: nothing more is asked or written.
    const { ports, modelCalls } = simulate([ANSWER]);
    const { succeeded } = await dispatch(ports);
    expect(succeeded).toBe(1);
    expect(modelCalls).toHaveLength(0);
    expect(await workOf(runId)).toMatchObject({ status: "succeeded" });
  });
});
