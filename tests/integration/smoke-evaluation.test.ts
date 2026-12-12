import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { evaluationCases } from "@/server/agent/eval-cases";
import { liveEvaluationRoutes, smokeCases } from "@/server/agent/live-eval";
import {
  queueSmokeEvaluation,
  readMonitoringSummary,
  smokeEvaluationCost,
} from "@/server/modules/monitoring/service";
import type { WorkflowJob } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { ApiError } from "@/server/platform/http/api-error";
import { windowStartOf } from "@/server/platform/llm/quota-ledger";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";
import { createSimulatedModel } from "@/server/platform/llm/simulated-model";
import { createEvaluationRunHandler, evaluationRunBuried } from "@/workflows/evaluation-run";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const now = new Date();
const smoke = smokeCases(evaluationCases());
const standardRoutes = liveEvaluationRoutes(DEFAULT_ROUTES).length;

const handler = createEvaluationRunHandler(() => ({
  db: sql,
  model: () => createSimulatedModel({ id: "live" }),
}));

function jobFor(
  runId: string,
  renewLease = () => Promise.resolve(true),
  isLastAttempt = false,
): WorkflowJob {
  return { userId: owner, input: { runId }, renewLease, resumeAt: () => undefined, isLastAttempt };
}

async function runStatus(runId: string): Promise<string | undefined> {
  const [row] = await sql<{ status: string }[]>`select status from eval_runs where id = ${runId}`;
  return row?.status;
}

async function clean() {
  await sql`delete from eval_runs`;
  await withOwner(sql, owner, (tx) => tx`delete from workflow_records`);
  await sql`delete from quota_ledger where window_start = ${windowStartOf(now)}`;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '7401', 'sim-7401')`,
  );
});
beforeEach(clean);
afterAll(async () => {
  await clean();
  await sql`delete from users where id = ${owner}`;
  await sql.end();
});

describe("smoke evaluation from the monitoring screen", () => {
  it("states its cost in requests, and in tokens once a live run has completed", async () => {
    const before = await smokeEvaluationCost(sql);
    expect(before).toMatchObject({ cases: smoke.length, routes: standardRoutes, tokens: null });
    expect(before.requests).toBeGreaterThanOrEqual(smoke.length * standardRoutes);

    const runId = await queueSmokeEvaluation(sql, { userId: owner, now });
    await handler(jobFor(runId));
    const after = await smokeEvaluationCost(sql);
    expect(after.tokens).not.toBeNull();
    expect(after.tokens).toBeGreaterThan(0);
  });

  it("opens a running smoke run with one queued attempt, and refuses a second while it runs", async () => {
    const runId = await queueSmokeEvaluation(sql, { userId: owner, now });
    expect(await runStatus(runId)).toBe("running");
    const work = await withOwner(
      sql,
      owner,
      (tx) => tx<{ kind: string; subjectId: string; maxAttempts: number; status: string }[]>`
        select kind, subject_id as "subjectId", max_attempts as "maxAttempts", status
        from workflow_records`,
    );
    expect(work).toEqual([
      { kind: "evaluation_run", subjectId: runId, maxAttempts: 1, status: "queued" },
    ]);
    const second = queueSmokeEvaluation(sql, { userId: owner, now });
    await expect(second).rejects.toBeInstanceOf(ApiError);
    await expect(second).rejects.toMatchObject({ status: 409, code: "evaluation_running" });
    const [{ count } = { count: 0 }] = await sql<{ count: number }[]>`
      select count(*)::int as count from eval_runs`;
    expect(count).toBe(1);
  });

  it("lets two submits at the same moment open only one run", async () => {
    const results = await Promise.allSettled([
      queueSmokeEvaluation(sql, { userId: owner, now }),
      queueSmokeEvaluation(sql, { userId: owner, now }),
    ]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  });

  it("does not let a run stuck as running for over two hours block a new one", async () => {
    const stuck = uuidv7();
    await sql`insert into eval_runs (id, kind, created_at)
      values (${stuck}, 'smoke', now() - interval '3 hours')`;
    const runId = await queueSmokeEvaluation(sql, { userId: owner, now });
    expect(runId).not.toBe(stuck);
  });
});

describe("smoke evaluation work", () => {
  it("scores the smoke set on every standard route and shows it on the screen", async () => {
    const runId = await queueSmokeEvaluation(sql, { userId: owner, now });
    await handler(jobFor(runId));
    expect(await runStatus(runId)).toBe("completed");
    const { evaluation } = await readMonitoringSummary(sql, { userId: owner, now: new Date() });
    const { latestRun, routes } = evaluation;
    expect(latestRun).toMatchObject({
      kind: "smoke",
      status: "completed",
      caseCount: smoke.length * standardRoutes,
    });
    expect(routes.map(({ routeKey }) => routeKey).sort()).toEqual(
      liveEvaluationRoutes(DEFAULT_ROUTES)
        .map(({ key }) => key)
        .sort(),
    );
    // gemini-public reads public data only; the cases run as personal data, so it is not scored.
    expect(routes.map(({ routeKey }) => routeKey)).not.toContain("gemini-public");
  });

  it("stops without closing the run when the lease is lost", async () => {
    const runId = await queueSmokeEvaluation(sql, { userId: owner, now });
    await expect(handler(jobFor(runId, () => Promise.resolve(false)))).rejects.toThrow(
      "live evaluation stopped",
    );
    expect(await runStatus(runId)).toBe("running");
    const [{ count } = { count: 0 }] = await sql<{ count: number }[]>`
      select count(*)::int as count from eval_results where run_id = ${runId}`;
    expect(count).toBe(1);
  });

  it("closes the run as failed when its last attempt fails before scoring starts", async () => {
    const runId = await queueSmokeEvaluation(sql, { userId: owner, now });
    const unbuildable = createEvaluationRunHandler(() => ({
      db: sql,
      model: () => {
        throw new Error("provider not configured");
      },
    }));
    await expect(unbuildable(jobFor(runId))).rejects.toThrow("provider not configured");
    expect(await runStatus(runId)).toBe("running");
    await expect(unbuildable(jobFor(runId, undefined, true))).rejects.toThrow(
      "provider not configured",
    );
    expect(await runStatus(runId)).toBe("failed");
  });

  it("keeps the run open for the new owner when the lease is lost on the last attempt", async () => {
    const runId = await queueSmokeEvaluation(sql, { userId: owner, now });
    await expect(handler(jobFor(runId, () => Promise.resolve(false), true))).rejects.toThrow(
      "live evaluation stopped",
    );
    expect(await runStatus(runId)).toBe("running");
  });

  it("does nothing for a run that was already closed", async () => {
    const runId = await queueSmokeEvaluation(sql, { userId: owner, now });
    await sql`update eval_runs set status = 'failed', finished_at = now() where id = ${runId}`;
    await handler(jobFor(runId));
    const [{ count } = { count: 0 }] = await sql<{ count: number }[]>`
      select count(*)::int as count from eval_results where run_id = ${runId}`;
    expect(count).toBe(0);
  });

  it("closes the run as failed when its work is buried", async () => {
    const runId = await queueSmokeEvaluation(sql, { userId: owner, now });
    await withOwner(sql, owner, (tx) =>
      evaluationRunBuried(tx, { userId: owner, input: { runId } }),
    );
    expect(await runStatus(runId)).toBe("failed");
  });
});
