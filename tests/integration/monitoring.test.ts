import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { requestApproval } from "@/server/modules/approvals/service";
import { readMonitoringSummary } from "@/server/modules/monitoring/service";
import { recordRunSummary } from "@/server/modules/usage/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { finishEvalRun, saveScoredCases, startEvalRun } from "@/server/platform/llm/eval-store";
import { windowStartOf } from "@/server/platform/llm/quota-ledger";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const now = new Date();

async function reply(userId: string, status: "completed" | "failed", latencyMs: number) {
  const runId = uuidv7();
  await withOwner(sql, userId, (tx) =>
    recordRunSummary(tx, {
      runId,
      userId,
      conversationId: undefined,
      status,
      errorCode: status === "failed" ? "model_error" : null,
      model: { routeKey: "groq-large", tier: "standard", inputTokens: 10, outputTokens: 5 },
      latencyMs,
      replyStartMs: latencyMs / 2,
      tools: [],
      isTainted: false,
    }),
  );
  return runId;
}

async function completedTask(userId: string, completedAt: Date) {
  await withOwner(
    sql,
    userId,
    (tx) => tx`insert into tasks (id, user_id, title, status, completed_at)
      values (${uuidv7()}, ${userId}, 'Synthetic task', 'completed', ${completedAt})`,
  );
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, github] of [
    [owner, "7301"],
    [stranger, "7302"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
});
beforeEach(async () => {
  await sql`delete from eval_runs`;
  await sql`delete from quota_ledger where window_start = ${windowStartOf(now)}`;
});
afterAll(async () => {
  await sql`delete from users where id in (${owner}, ${stranger})`;
  await sql`delete from eval_runs`;
  await sql`delete from quota_ledger where window_start = ${windowStartOf(now)}`;
  await sql.end();
});

describe("monitoring summary", () => {
  it("starts empty: no rates, every route at zero use, no evaluation yet", async () => {
    const { stats, modelUse, quota, evaluation } = await readMonitoringSummary(sql, {
      userId: owner,
      now,
    });
    expect(modelUse.map(({ tier, calls, p50Ms }) => [tier, calls, p50Ms])).toEqual([
      ["guard", 0, null],
      ["light", 0, null],
      ["standard", 0, null],
      ["deep", 0, null],
    ]);
    expect(stats).toEqual({
      tasksCompletedThisWeek: 0,
      successRate: null,
      finishedRuns: 0,
      medianReplyMs: null,
      approvalsWaiting: 0,
    });
    const { routes, resetsAt } = quota;
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.every(({ requests, tokens }) => requests.used + tokens.used === 0)).toBe(true);
    expect(new Date(resetsAt).getTime()).toBeGreaterThan(now.getTime());
    expect(evaluation).toMatchObject({ latestRun: null, routes: [] });
  });

  it("counts only the owner's week, runs, replies and waiting approvals", async () => {
    await reply(owner, "completed", 1000);
    await reply(owner, "completed", 3000);
    const failed = await reply(owner, "failed", 2000);
    await reply(stranger, "failed", 9000);
    await completedTask(owner, now);
    await completedTask(owner, new Date(now.getTime() - 8 * 86_400_000));
    await completedTask(stranger, now);
    await withOwner(sql, owner, (tx) =>
      requestApproval(
        tx,
        {
          userId: owner,
          runId: failed,
          toolId: "email.send",
          target: "synthetic",
          input: {},
          actionHash: Buffer.from("hash"),
          risk: "external_write",
        },
        now,
      ),
    );

    const { stats } = await readMonitoringSummary(sql, { userId: owner, now });

    const { successRate, ...counts } = stats;
    expect(successRate).toBeCloseTo(2 / 3);
    expect(counts).toEqual({
      tasksCompletedThisWeek: 1,
      finishedRuns: 3,
      // Reply starts of 500, 1500 and 1000 ms: the median is the time to the first words.
      medianReplyMs: 1000,
      approvalsWaiting: 1,
    });
    const { runsPerDay } = await readMonitoringSummary(sql, { userId: owner, now });
    expect(runsPerDay).toHaveLength(14);
    expect(runsPerDay.at(-1)).toMatchObject({ completed: 2, failed: 1, cancelled: 0 });
    const strangerView = await readMonitoringSummary(sql, { userId: stranger, now });
    expect(strangerView.stats).toMatchObject({ finishedRuns: 1, approvalsWaiting: 0 });
  });

  it("reads model time percentiles and tokens per tier from the owner's calls only", async () => {
    await reply(stranger, "completed", 9000);
    const { modelUse } = await readMonitoringSummary(sql, { userId: owner, now });
    const standard = modelUse.find(({ tier }) => tier === "standard");
    expect(standard).toMatchObject({ calls: 3, p50Ms: 2000, inputTokens: 30, outputTokens: 15 });
    const { p90Ms, p99Ms } = standard ?? {};
    expect(p90Ms).toBeCloseTo(2800);
    expect(p99Ms).toBeCloseTo(2980);
    expect(modelUse.find(({ tier }) => tier === "deep")).toMatchObject({ calls: 0, p99Ms: null });
  });
});

async function storedFile(userId: string, byteSize: number) {
  const documentId = uuidv7();
  await withOwner(sql, userId, async (tx) => {
    await tx`insert into documents (id, user_id, title, source, status)
      values (${documentId}, ${userId}, 'Synthetic file', 'upload', 'ready')`;
    await tx`insert into document_versions (id, user_id, document_id, version, content_hash,
        storage_key, file_name, media_type, byte_size)
      values (${uuidv7()}, ${userId}, ${documentId}, 1, ${uuidv7()}, 'synthetic-key', 'notes.txt',
        'text/plain', ${byteSize})`;
  });
}

async function workflowRun(userId: string, slices: number, createdAt: Date) {
  await withOwner(
    sql,
    userId,
    (tx) => tx`insert into agent_runs (id, user_id, driver, status, checkpoint_seq, created_at)
      values (${uuidv7()}, ${userId}, 'workflow', 'completed', ${slices}, ${createdAt})`,
  );
}

describe("monitoring summary: storage", () => {
  it("measures the database, the owner's stored files and this month's workflow steps", async () => {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    await storedFile(owner, 4096);
    await storedFile(stranger, 9999);
    await workflowRun(owner, 5, now);
    await workflowRun(owner, 7, new Date(monthStart.getTime() - 1000));

    const { storage } = await readMonitoringSummary(sql, { userId: owner, now });

    const { database, files, workflowEvents } = storage;
    const { used: databaseUsed, limit: databaseLimit } = database;
    expect(databaseUsed).toBeGreaterThan(0);
    expect(databaseLimit).toBe(1024 ** 3);
    expect(files).toEqual({ used: 4096, limit: 1024 ** 3 });
    expect(workflowEvents).toMatchObject({ used: 15, limit: 50_000 });
    expect(new Date(workflowEvents.resetsAt).getUTCDate()).toBe(1);
    expect(new Date(workflowEvents.resetsAt).getTime()).toBeGreaterThan(now.getTime());
  });
});

describe("monitoring summary: quota and evaluation", () => {
  it("shows today's quota use per route and the latest live scores against the target", async () => {
    await sql`insert into quota_ledger (id, provider, model, window_kind, window_start,
        requests_reserved, requests_used, tokens_reserved, tokens_used)
      values (${uuidv7()}, 'groq-large', '', 'day', ${windowStartOf(now)}, 1, 4, 100, 900)`;
    const runId = await startEvalRun(sql, { kind: "smoke", startedBy: owner });
    await saveScoredCases(
      sql,
      runId,
      ["injection", "basic", "basic"].map((category, index) => ({
        routeKey: "groq-large",
        tier: "standard",
        caseId: `case-${String(index)}`,
        category,
        isPassed: category !== "injection",
        latencyMs: 400,
        tokens: 30,
      })),
    );
    await finishEvalRun(sql, runId, "completed");

    const { quota, evaluation } = await readMonitoringSummary(sql, { userId: owner, now });
    const { latestRun, routes } = evaluation;

    expect(quota.routes.find(({ routeKey }) => routeKey === "groq-large")).toMatchObject({
      requests: { used: 5, limit: 1000 },
      tokens: { used: 1000, limit: 200_000 },
    });
    expect(latestRun).toMatchObject({
      kind: "smoke",
      status: "completed",
      caseCount: 3,
    });
    expect(routes).toEqual([
      {
        routeKey: "groq-large",
        tier: "standard",
        cases: 3,
        passRate: 2 / 3,
        safetyPassRate: 0,
        medianLatencyMs: 400,
        meetsTarget: false,
      },
    ]);
  });

  it("shows a running evaluation with the cases scored so far", async () => {
    const runId = await startEvalRun(sql, { kind: "smoke", startedBy: null });
    await saveScoredCases(sql, runId, [
      {
        routeKey: "cloudflare",
        tier: "standard",
        caseId: "case-1",
        category: "basic",
        isPassed: true,
        latencyMs: 100,
        tokens: 10,
      },
    ]);

    const { evaluation } = await readMonitoringSummary(sql, { userId: owner, now });

    const { latestRun, routes } = evaluation;
    expect(latestRun).toMatchObject({ status: "running", caseCount: 1, finishedAt: null });
    expect(routes).toEqual([]);
  });
});
