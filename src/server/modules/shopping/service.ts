/**
 * Shopping module's surface (SHOP-1 to SHOP-8, ADR-076). Responsibility: start a shopping run (row
 * plus queued work in one transaction), show runs and their comparison, cancel, and run one slice of
 * a run for the workflow. Public: estimateShopping, startShopping, listShopping, getShopping,
 * cancelShopping, failUnfinishedShopping, runShoppingSlice, type ShoppingSliceDeps.
 * Every function runs in an owner transaction; nothing here reads another owner's rows.
 */
import { estimateShopping } from "@/contracts/shopping-estimate";
import {
  shoppingViewSchema,
  type ShoppingView,
  type StartShoppingInput,
} from "@/contracts/shopping";
import { collectionExists } from "@/server/modules/knowledge/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import { initialShoppingState } from "./pipeline";
import { buildShoppingReport } from "./report";
import * as repository from "./repository";
import { shoppingStateSchema } from "./state";

export { estimateShopping } from "@/contracts/shopping-estimate";
export { runShoppingSlice, type ShoppingSliceDeps } from "./slice";

const LIST_LIMIT = 50;

export async function startShopping(
  tx: Tx,
  { userId, input }: { userId: string; input: StartShoppingInput },
): Promise<string> {
  const { request, collectionId } = input;
  if (collectionId !== undefined && !(await collectionExists(tx, collectionId))) {
    throw errors.invalidInput("That collection does not exist.", { fields: ["collectionId"] });
  }
  const id = uuidv7();
  const { tokens: estimatedTokens } = estimateShopping();
  const state = initialShoppingState(input);
  await repository.insertRun(tx, { id, userId, request, state, estimatedTokens, collectionId });
  await enqueueWorkflow(tx, {
    userId,
    kind: "shopping_run",
    subjectId: id,
    input: { runId: id },
  });
  return id;
}

/** Progress read from the stored state; an unreadable state shows as failed. */
function progressOf(stored: unknown) {
  const { success, data: state } = shoppingStateSchema.safeParse(stored);
  if (!success) {
    const none = { step: "failed", question: null, pagesFound: 0, pagesRead: 0 };
    return { ...none, report: null, isReadable: false };
  }
  const { phase, question = null, candidates, cursor } = state;
  // The cursor counts searches until reading starts, then pages tried (read or skipped).
  const pagesRead = phase === "search" || candidates.length === 0 ? 0 : cursor;
  const report = phase === "done" ? (buildShoppingReport(state) ?? null) : null;
  const progress = { step: phase, question, pagesFound: candidates.length, pagesRead };
  return { ...progress, report, isReadable: true };
}

function toView(row: repository.RunRow): ShoppingView {
  const { id, request, status, estimated_tokens, resume_at, failure_code } = row;
  const { document_id, created_at, finished_at } = row;
  const { isReadable, ...progress } = progressOf(row.state);
  return shoppingViewSchema.parse({
    ...{ id, request, status, ...progress },
    estimatedTokens: estimated_tokens,
    resumeAt: resume_at?.toISOString() ?? null,
    failureCode: failure_code ?? (isReadable ? null : "unreadable_state"),
    documentId: document_id,
    createdAt: created_at.toISOString(),
    finishedAt: finished_at?.toISOString() ?? null,
  });
}

export async function listShopping(tx: Tx): Promise<ShoppingView[]> {
  return (await repository.listRuns(tx, LIST_LIMIT)).map(toView);
}

export async function getShopping(tx: Tx, id: string): Promise<ShoppingView> {
  const row = await repository.findRun(tx, id);
  if (row === undefined) {
    throw errors.notFound();
  }
  return toView(row);
}

/** Cancels a run that has not ended; asking again after it ended is a conflict. */
export async function cancelShopping(tx: Tx, id: string): Promise<void> {
  if (await repository.requestCancel(tx, id)) {
    return;
  }
  if ((await repository.findRun(tx, id)) === undefined) {
    throw errors.notFound();
  }
  throw errors.conflict("shopping_ended", "This shopping research has already ended.");
}

/** Marks a run failed when no attempt will continue it; a run that already ended is left as it is. */
export async function failUnfinishedShopping(tx: Tx, id: string): Promise<void> {
  await repository.failUnfinished(tx, id, "retries_exhausted");
}
