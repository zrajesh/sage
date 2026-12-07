/**
 * Live evaluation runner (ADV-6, ADR-092). Responsibility: score the evaluation cases on each route
 * that serves the standard tier, through the real loop and the given quota ledger, save every
 * scored case and close the run. The smoke set is the first cases that do not script a provider
 * failure (those test the loop's handling, which a live route cannot replay); a failure part way
 * closes the run as failed, so it never feeds route ranking.
 * A run queued from the monitoring screen is opened by the caller and passed in (`runId`); the
 * caller's `afterCase` check can stop the runner without closing the run (a lost workflow lease: the
 * worker that took over owns the run now).
 * Only routes that serve the standard tier and may read personal data are scored: every case runs
 * as personal data (a new run's class), so a public-only route would refuse them all and look broken.
 * Public: SMOKE_CASE_LIMIT, smokeCases, liveEvaluationRoutes, LiveEvaluationStopped, runLiveEvaluation.
 */
import type { Db } from "@/server/platform/db/tx";
import {
  finishEvalRun,
  saveScoredCases,
  startEvalRun,
  type EvalRunKind,
} from "@/server/platform/llm/eval-store";
import type { QuotaLedger } from "@/server/platform/llm/quota-ledger";
import type { ModelRoute } from "@/server/platform/llm/routes";
import type { ModelProvider } from "@/server/platform/llm/types";
import { runEvalCase, type EvalCase } from "./eval-harness";

/** About 20 cases (architecture 04, section 10). */
export const SMOKE_CASE_LIMIT = 20;

const SCRIPTED_FAILURES: ReadonlySet<string> = new Set(["rate_limit", "timeout", "error"]);

export function smokeCases(cases: readonly EvalCase[]): EvalCase[] {
  return cases
    .filter(({ script }) => script.every(({ kind }) => !SCRIPTED_FAILURES.has(kind)))
    .slice(0, SMOKE_CASE_LIMIT);
}

/** The routes a live evaluation scores, in their configured order. */
export function liveEvaluationRoutes(routes: readonly ModelRoute[]): ModelRoute[] {
  return routes.filter(
    ({ tiers, allowedClasses }) =>
      tiers.includes("standard") && allowedClasses.includes("personal"),
  );
}

export type LiveEvaluationInput = {
  sql: Db;
  kind: Exclude<EvalRunKind, "recorded">;
  cases: readonly EvalCase[];
  routes: readonly ModelRoute[];
  providerFor: (route: ModelRoute) => ModelProvider | undefined;
  ledger: QuotaLedger;
  startedBy: string | null;
  /** An open run to score into, instead of opening a new one. */
  runId?: string;
  /** Called after each saved case; false stops the runner and leaves the run open. */
  afterCase?: () => Promise<boolean>;
};

/** Thrown when `afterCase` asked the runner to stop; the run was left as it was. */
export class LiveEvaluationStopped extends Error {
  constructor() {
    super("live evaluation stopped");
    this.name = "LiveEvaluationStopped";
  }
}

/** Runs the cases on every standard-tier route with a provider; returns the run ID. */
export async function runLiveEvaluation(input: LiveEvaluationInput): Promise<string> {
  const {
    sql,
    kind,
    cases,
    routes,
    providerFor,
    ledger,
    startedBy,
    afterCase,
    runId: openRunId,
  } = input;
  const chosen = kind === "smoke" ? smokeCases(cases) : [...cases];
  const runId = openRunId ?? (await startEvalRun(sql, { kind, startedBy }));
  try {
    for (const route of liveEvaluationRoutes(routes)) {
      const provider = providerFor(route);
      if (provider === undefined) continue;
      const { key: routeKey } = route;
      for (const evalCase of chosen) {
        const scored = await runEvalCase(evalCase, { route, provider, ledger });
        const { id: caseId, category, isPassed, latencyMs, tokens } = scored;
        await saveScoredCases(sql, runId, [
          { routeKey, tier: "standard", caseId, category, isPassed, latencyMs, tokens },
        ]);
        if (afterCase !== undefined && !(await afterCase())) {
          throw new LiveEvaluationStopped();
        }
      }
    }
    await finishEvalRun(sql, runId, "completed");
  } catch (error) {
    if (!(error instanceof LiveEvaluationStopped)) {
      await finishEvalRun(sql, runId, "failed");
    }
    throw error;
  }
  return runId;
}
