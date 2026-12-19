/**
 * Evaluation run workflow (ADV-6, ADR-094). Responsibility: score the smoke cases on every standard
 * route for a run queued from the monitoring screen. Input is the evaluation run's id. The work has
 * one attempt: a failure closes the run as failed (the runner does, and the handler does for a failure
 * before or after the runner, such as a provider that is not configured), and work a stopped process left
 * behind is buried, which closes the run as failed too. The lease is renewed after each case; once it
 * is lost the handler stops and leaves the run to the worker that took over.
 * Public: createEvaluationRunHandler(deps), runEvaluationWork, evaluationRunBuried.
 */
import * as z from "zod/mini";
import { evaluationCases } from "@/server/agent/eval-cases";
import { LiveEvaluationStopped, runLiveEvaluation } from "@/server/agent/live-eval";
import {
  PermanentWorkflowError,
  type BuriedHandlers,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { getConfig } from "@/server/platform/config/config";
import { log } from "@/server/platform/http/logger";
import { getDb } from "@/server/platform/db/client";
import type { Db } from "@/server/platform/db/tx";
import { finishEvalRun, isEvalRunOpen } from "@/server/platform/llm/eval-store";
import { createPostgresLedger } from "@/server/platform/llm/quota-ledger-postgres";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";
import type { ModelProvider } from "@/server/platform/llm/types";
import { createProviders } from "@/server/platform/providers";

const inputSchema = z.object({ runId: z.uuid() });

/** The model is built inside the attempt, so a provider that cannot be built fails the run. */
export type EvaluationRunDeps = { db: Db; model: () => ModelProvider };

export function createEvaluationRunHandler(deps: () => EvaluationRunDeps): WorkflowHandler {
  return async (job) => {
    const { userId, input, renewLease, isLastAttempt = false } = job;
    const { success, data } = inputSchema.safeParse(input);
    if (!success) {
      throw new PermanentWorkflowError("invalid_input");
    }
    const { runId } = data;
    const { db, model: buildModel } = deps();
    try {
      const model = buildModel();
      if (!(await isEvalRunOpen(db, runId, "smoke"))) {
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
        runId,
        afterCase: renewLease,
      });
    } catch (error: unknown) {
      if (isLastAttempt && !(error instanceof LiveEvaluationStopped)) {
        // No attempt follows: a run left "running" would block every new start for hours.
        await closeAsFailed(db, runId);
      }
      throw error;
    }
  };
}

async function closeAsFailed(db: Db, runId: string): Promise<void> {
  try {
    await finishEvalRun(db, runId, "failed");
  } catch (closeError: unknown) {
    log("error", "evaluation_run.close_failed", {
      runId,
      causeName: closeError instanceof Error ? closeError.name : typeof closeError,
    });
  }
}

export const runEvaluationWork = createEvaluationRunHandler(() => ({
  db: getDb(),
  model: () => createProviders(getConfig()).model,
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
