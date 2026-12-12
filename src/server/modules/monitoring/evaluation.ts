/**
 * Smoke evaluation from the monitoring screen (ADV-6, ADR-094). Responsibility: say what a smoke
 * evaluation costs in quota, and queue one: open the evaluation run and its background work in one
 * owner transaction, refusing while another live run is running. A run still marked running after
 * two hours no longer blocks a new one (its work was lost). The routes `liveEvaluationRoutes` names
 * are scored with the app's model provider, as chat uses it (ADR-092).
 * Public: STALE_RUN_MS, SmokeCost, smokeEvaluationCost, queueSmokeEvaluation.
 */
import type { EvalCase } from "@/server/agent/eval-harness";
import { evaluationCases } from "@/server/agent/eval-cases";
import { liveEvaluationRoutes, smokeCases } from "@/server/agent/live-eval";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import {
  hasRunningLiveRun,
  latestTokensPerCase,
  startEvalRun,
} from "@/server/platform/llm/eval-store";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";

export const STALE_RUN_MS = 2 * 3_600_000;

export type SmokeCost = {
  cases: number;
  routes: number;
  /** About one request per recorded model step of each case, on each route. */
  requests: number;
  /** From the newest completed live run's tokens per case; null before the first one. */
  tokens: number | null;
};

function modelSteps(cases: readonly EvalCase[]): number {
  return cases.reduce((sum, { script }) => sum + Math.max(1, script.length), 0);
}

export async function smokeEvaluationCost(db: Db): Promise<SmokeCost> {
  const chosen = smokeCases(evaluationCases());
  const routes = liveEvaluationRoutes(DEFAULT_ROUTES).length;
  const perCase = await latestTokensPerCase(db);
  return {
    cases: chosen.length,
    routes,
    requests: modelSteps(chosen) * routes,
    tokens: perCase === null ? null : Math.round(perCase * chosen.length * routes),
  };
}

/** Queues a smoke evaluation for the owner and returns its run ID; 409 while one is running. */
/** A cheap check before the start is counted against the hourly limit; the queue checks again. */
export async function refuseWhileEvaluationRuns(db: Db, now: Date): Promise<void> {
  if (await hasRunningLiveRun(db, new Date(now.getTime() - STALE_RUN_MS))) {
    throw errors.conflict("evaluation_running", "An evaluation is already running.");
  }
}

export async function queueSmokeEvaluation(
  db: Db,
  input: { userId: string; now: Date },
): Promise<string> {
  const { userId, now } = input;
  return await withOwner(db, userId, async (tx) => {
    // One check-and-open at a time, so two quick submits cannot both start a run.
    await tx`select pg_advisory_xact_lock(hashtext('sage.live_evaluation'))`;
    if (await hasRunningLiveRun(tx, new Date(now.getTime() - STALE_RUN_MS))) {
      throw errors.conflict("evaluation_running", "An evaluation is already running.");
    }
    const runId = await startEvalRun(tx, { kind: "smoke", startedBy: userId });
    await enqueueWorkflow(tx, {
      ...{ userId, kind: "evaluation_run", subjectId: runId },
      input: { runId },
      maxAttempts: 1,
    });
    return runId;
  });
}
