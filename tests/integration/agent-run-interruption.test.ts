/**
 * Interruption and quota-waiting tests for background agent runs (task 4.6; architecture 07
 * section 4; ADR-052). Real Postgres; the model and the tools are simulated at their ports.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKGROUND_LIMITS } from "@/server/agent/types";
import type { ToolOutcome } from "@/server/modules/tools/service";
import { requestRunCancel } from "@/server/modules/usage/run-detail";
import { startBackgroundRun } from "@/server/modules/usage/service";
import { dispatchDue, type WorkflowHandler } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createAgentRunHandler, type AgentRunDeps } from "@/workflows/agent-run";
import {
  ANSWER,
  ASK_TOOL,
  LOOKUP_TOOL,
  OK_TOOL,
  quotaUntil,
  simulate,
} from "../helpers/agent-run-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);
const HOUR_MS = 60 * 60 * 1000;
const idle: WorkflowHandler = () => Promise.resolve();

function dispatch(deps: Omit<AgentRunDeps, "db" | "tools">, leaseSeconds?: number) {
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
    ...(leaseSeconds === undefined ? {} : { leaseSeconds }),
  });
}

async function start(): Promise<string> {
  return await as(owner, (tx) =>
    startBackgroundRun(tx, {
      userId: owner,
      messages: [{ role: "user", content: "Look this up." }],
    }),
  );
}

type RunRow = { status: string; error_code: string | null; resume_at: Date | null };
type WorkRow = { status: string; attempts: number; next_attempt_at: Date };

async function runOf(runId: string): Promise<RunRow | undefined> {
  const rows = await as(
    owner,
    (tx) => tx<RunRow[]>`select status, error_code, resume_at from agent_runs where id = ${runId}`,
  );
  return rows[0];
}

async function workOf(runId: string): Promise<WorkRow | undefined> {
  const rows = await as(
    owner,
    (tx) => tx<WorkRow[]>`
      select status, attempts, next_attempt_at from workflow_records where subject_id = ${runId}`,
  );
  return rows[0];
}

async function stepKinds(runId: string): Promise<string[]> {
  const rows = await as(
    owner,
    (tx) => tx<{ kind: string }[]>`
      select kind from agent_steps where run_id = ${runId} order by sequence`,
  );
  return rows.map(({ kind }) => kind);
}

/** Stands in for the passing of a wait or back-off: makes the run's work due now. */
async function makeDue(runId: string): Promise<void> {
  await as(
    owner,
    (tx) => tx`
      update workflow_records set next_attempt_at = now() - interval '1 second'
      where subject_id = ${runId}`,
  );
}

/** A clock that moves a second each time it is read. */
function tickingClock(): () => number {
  let clock = 0;
  return () => {
    clock += 1000;
    return clock;
  };
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9601"],
    [other, "9602"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
beforeEach(async () => {
  await as(owner, (tx) => tx`delete from workflow_records`);
  await as(owner, (tx) => tx`delete from agent_runs`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("background agent runs", () => {
  it("runs to completion in one attempt, recording each model and tool step", async () => {
    const runId = await start();
    const { ports } = simulate([ASK_TOOL, ANSWER]);
    const { succeeded } = await dispatch(ports);
    expect(succeeded).toBe(1);
    expect(await runOf(runId)).toMatchObject({ status: "completed", error_code: null });
    expect(await stepKinds(runId)).toEqual(["model", "tool", "model"]);
    expect(await workOf(runId)).toMatchObject({ status: "succeeded", attempts: 1 });
  });

  it("refuses another owner's run for good", async () => {
    const runId = await start();
    const { ports } = simulate([ANSWER]);
    const handler = createAgentRunHandler({ db: sql, tools: [LOOKUP_TOOL], ...ports });
    const job = { renewLease: () => Promise.resolve(true), resumeAt: () => undefined };
    await expect(handler({ ...job, userId: other, input: { runId } })).rejects.toMatchObject({
      code: "run_not_found",
    });
    expect(await runOf(runId)).toMatchObject({ status: "queued" });
  });
});

describe("quota waiting", () => {
  it("waits for the reset time, then resumes where it stopped", async () => {
    const runId = await start();
    const resetAt = new Date(Date.now() + HOUR_MS);
    const { waiting } = await dispatch(simulate([ASK_TOOL, quotaUntil(resetAt)]).ports);
    expect(waiting).toBe(1);
    expect(await runOf(runId)).toMatchObject({ status: "awaiting_quota", resume_at: resetAt });
    const work = await workOf(runId);
    expect(work).toMatchObject({ status: "queued", attempts: 0 });
    expect(Math.abs((work?.next_attempt_at.getTime() ?? 0) - resetAt.getTime())).toBeLessThan(2000);

    // Not due before the reset: nothing runs.
    const { ports: earlyPorts, modelCalls: earlyCalls } = simulate([ANSWER]);
    await dispatch(earlyPorts);
    expect(earlyCalls).toHaveLength(0);

    await makeDue(runId);
    const { ports, modelCalls, toolCalls } = simulate([ANSWER]);
    await dispatch(ports);
    expect(modelCalls).toHaveLength(1);
    expect(toolCalls).toHaveLength(0);
    expect(await runOf(runId)).toMatchObject({ status: "completed", resume_at: null });
    expect(await stepKinds(runId)).toEqual(["model", "tool", "model"]);
    expect(await workOf(runId)).toMatchObject({ status: "succeeded", attempts: 1 });
  });

  it("never uses up its attempts by waiting", async () => {
    const runId = await start();
    const resetAt = new Date(Date.now() + 60_000);
    for (let wait = 0; wait < 7; wait += 1) {
      await makeDue(runId);
      await dispatch(simulate([quotaUntil(resetAt)]).ports);
    }
    expect(await workOf(runId)).toMatchObject({ status: "queued", attempts: 0 });
    expect(await runOf(runId)).toMatchObject({ status: "awaiting_quota" });
  });

  it("ends at once when the owner cancels it while it waits", async () => {
    const runId = await start();
    await dispatch(simulate([quotaUntil(new Date(Date.now() + HOUR_MS))]).ports);
    await as(owner, (tx) => requestRunCancel(tx, runId));
    expect(await runOf(runId)).toMatchObject({ status: "cancelled", resume_at: null });

    await makeDue(runId);
    const { ports, modelCalls } = simulate([ANSWER]);
    await dispatch(ports);
    expect(modelCalls).toHaveLength(0);
    expect(await runOf(runId)).toMatchObject({ status: "cancelled" });
    expect(await workOf(runId)).toMatchObject({ status: "succeeded" });
  });
});

describe("interruption", () => {
  it("resumes a crashed worker's run from its last checkpoint; the stale worker writes nothing", async () => {
    const runId = await start();
    let release: (outcome: ToolOutcome) => void = () => undefined;
    const hang = () =>
      new Promise<ToolOutcome>((resolve) => {
        release = resolve;
      });
    // The first worker stops answering inside the tool call, as a crashed process would.
    const crashed = simulate([ASK_TOOL, ANSWER], hang);
    const { ports: stalePorts, toolCalls: staleTools, modelCalls: staleModel } = crashed;
    const stale = dispatch(stalePorts, 1);
    await vi.waitFor(() => {
      expect(staleTools).toHaveLength(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 1200));

    const { ports, modelCalls, toolCalls } = simulate([ANSWER]);
    const { succeeded } = await dispatch(ports);
    expect(succeeded).toBe(1);
    // Resumed from the checkpoint: the model is not asked again for the call it already made, and
    // the repeated tool call carries the same idempotency key, so the tool can deduplicate it.
    expect(modelCalls).toHaveLength(1);
    const keys = (calls: typeof toolCalls) => calls.map(({ idempotencyKey }) => idempotencyKey);
    expect(keys(toolCalls)).toEqual(keys(staleTools));
    expect(await stepKinds(runId)).toEqual(["model", "tool", "model"]);

    // The stale worker wakes up: its step and checkpoint are fenced off, its result not recorded.
    release(OK_TOOL);
    const { skipped } = await stale;
    expect(skipped).toBe(1);
    expect(staleModel).toHaveLength(1);
    expect(await stepKinds(runId)).toEqual(["model", "tool", "model"]);
    expect(await runOf(runId)).toMatchObject({ status: "completed" });
    expect(await workOf(runId)).toMatchObject({ status: "succeeded", attempts: 2 });
  });

  it("retries a slice that failed and continues from the checkpoint", async () => {
    const runId = await start();
    const failing = simulate([ASK_TOOL], () => Promise.reject(new Error("connection reset")));
    const { retrying } = await dispatch(failing.ports);
    expect(retrying).toBe(1);
    expect(await runOf(runId)).toMatchObject({ status: "running" });

    await makeDue(runId);
    const { ports, modelCalls, toolCalls } = simulate([ANSWER]);
    await dispatch(ports);
    expect(modelCalls).toHaveLength(1);
    expect(toolCalls).toHaveLength(1);
    expect(await runOf(runId)).toMatchObject({ status: "completed" });
    expect(await workOf(runId)).toMatchObject({ status: "succeeded", attempts: 2 });
  });

  it("fails the run when its last attempt fails, so nothing waits on it for ever", async () => {
    const runId = await start();
    await as(
      owner,
      (tx) => tx`update workflow_records set max_attempts = 1 where subject_id = ${runId}`,
    );
    const failing = simulate([ASK_TOOL], () => Promise.reject(new Error("connection reset")));
    const { dead } = await dispatch(failing.ports);
    expect(dead).toBe(1);
    expect(await runOf(runId)).toMatchObject({ status: "failed", error_code: "retries_exhausted" });
  });

  it("hands a long run to a fresh attempt at its slice time without using an attempt", async () => {
    const runId = await start();
    const { ports, modelCalls, toolCalls } = simulate([ASK_TOOL, ANSWER]);
    const deps = { ...ports, nowMs: tickingClock(), sliceMs: 1500 };
    let waits = 0;
    for (let round = 0; round < 5 && (await runOf(runId))?.status !== "completed"; round += 1) {
      const { waiting } = await dispatch(deps);
      waits += waiting;
    }
    expect(waits).toBeGreaterThanOrEqual(1);
    expect(await runOf(runId)).toMatchObject({ status: "completed" });
    expect(modelCalls).toHaveLength(2);
    expect(toolCalls).toHaveLength(1);
    expect(await workOf(runId)).toMatchObject({ status: "succeeded", attempts: 1 });
  });

  it("stops a run that reaches its total time limit", async () => {
    const runId = await start();
    const { ports } = simulate([ASK_TOOL, ASK_TOOL, ASK_TOOL, ANSWER]);
    const limits = { ...BACKGROUND_LIMITS, wallTimeMs: 2500, maxIdenticalCalls: 9 };
    await dispatch({ ...ports, nowMs: tickingClock(), limits });
    expect(await runOf(runId)).toMatchObject({ status: "failed", error_code: "limit_wall_time" });
  });
});
