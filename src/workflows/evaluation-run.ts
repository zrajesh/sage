/**
 * Evaluation run workflow (ADV-6, ADR-094). Responsibility: score the smoke cases on every standard
 * route for a run queued from the monitoring screen. Input is the evaluation run's id. The work has
 * one attempt: a failure closes the run as failed (the runner does), and work a stopped process left
 * behind is buried, which closes the run as failed too. The lease is renewed after each case; once it
 * is lost the handler stops and leaves the run to the worker that took over.
 * Public: createEvaluationRunHandler(deps), runEvaluationWork, evaluationRunBuried.
 */
import { z } from "zod";
import { evaluationCases } from "@/server/agent/eval-cases";
import { runLiveEvaluation } from "@/server/agent/live-eval";
import {
  PermanentWorkflowError,
  type BuriedHandlers,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import type { Db } from "@/server/platform/db/tx";
import { finishEvalRun, isEvalRunOpen } from "@/server/platform/llm/eval-store";
import { createPostgresLedger } from "@/server/platform/llm/quota-ledger-postgres";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";
import type { ModelProvider } from "@/server/platform/llm/types";
import { createProviders } from "@/server/platform/providers";

const inputSchema = z.object({ runId: z.uuid() });

export type EvaluationRunDeps = { db: Db; model: ModelProvider };

export function createEvaluationRunHandler(deps: () => EvaluationRunDeps): WorkflowHandler {
  return async (job) => {
    const { userId, input, renewLease } = job;
    const { success, data } = inputSchema.safeParse(input);
    if (!success) {
      throw new PermanentWorkflowError("invalid_input");
    }
    const { db, model } = deps();
    if (!(await isEvalRunOpen(db, data.runId, "smoke"))) {
      // Closed meanwhile (or never a smoke run): nothing to score.
      return;
    }
    await runLiveEvaluation({
      sql: db,
      kind: "smoke",
      cases: evaluationCases(),
      routes: DEFAULT_ROUTES,
      providerFor: () => model,
      ledger: createPostgresLedger(db),
      startedBy: userId,
      runId: data.runId,
      afterCase: renewLease,
    });
  };
}

export const runEvaluationWork = createEvaluationRunHandler(() => ({
  db: getDb(),
  model: createProviders(getConfig()).model,
}));

export const evaluationRunBuried: NonNullable<BuriedHandlers["evaluation_run"]> = async (
  tx,
  job,
) => {
  const { success, data } = inputSchema.safeParse(job.input);
  if (success) {
    await finishEvalRun(tx, data.runId, "failed");
  }
};
