/**
 * Live evaluation runner (ADV-6, ADR-092). Responsibility: score the evaluation cases on each route
 * that serves the standard tier, through the real loop and the given quota ledger, save every
 * scored case and close the run. The smoke set is the first cases that do not script a provider
 * failure (those test the loop's handling, which a live route cannot replay); a failure part way
 * closes the run as failed, so it never feeds route ranking.
 * Public: SMOKE_CASE_LIMIT, smokeCases, runLiveEvaluation.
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

export type LiveEvaluationInput = {
  sql: Db;
  kind: Exclude<EvalRunKind, "recorded">;
  cases: readonly EvalCase[];
  routes: readonly ModelRoute[];
  providerFor: (route: ModelRoute) => ModelProvider | undefined;
  ledger: QuotaLedger;
  startedBy: string | null;
};

/** Runs the cases on every standard-tier route with a provider; returns the run ID. */
export async function runLiveEvaluation(input: LiveEvaluationInput): Promise<string> {
  const { sql, kind, cases, routes, providerFor, ledger, startedBy } = input;
  const chosen = kind === "smoke" ? smokeCases(cases) : [...cases];
  const runId = await startEvalRun(sql, { kind, startedBy });
  try {
    for (const route of routes.filter(({ tiers }) => tiers.includes("standard"))) {
      const provider = providerFor(route);
      if (provider === undefined) continue;
      const { key: routeKey } = route;
      for (const evalCase of chosen) {
        const scored = await runEvalCase(evalCase, { route, provider, ledger });
        const { id: caseId, category, isPassed, latencyMs, tokens } = scored;
        await saveScoredCases(sql, runId, [
          { routeKey, tier: "standard", caseId, category, isPassed, latencyMs, tokens },
        ]);
      }
    }
    await finishEvalRun(sql, runId, "completed");
  } catch (error) {
    await finishEvalRun(sql, runId, "failed");
    throw error;
  }
  return runId;
}
