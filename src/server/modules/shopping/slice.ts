/**
 * One slice of a shopping run (ADR-076), the same slice model as research runs (ADR-065).
 * Responsibility: take the run's fence, move the pipeline step by step from its stored state,
 * checkpoint after every step (renewing the work's lease), and end the slice as done, needs input,
 * failed, a wait for the quota reset, or a handoff to a fresh attempt when the slice time is used up.
 * A finished comparison is built by fixed rules and filed in Knowledge before the run ends as done
 * (SHOP-6); the owner is notified in the same transaction that ends it. Filing again after a crash
 * finds the same document. A worker that lost its fence or lease stops without writing.
 * Public: runShoppingSlice(deps, job, runId), type ShoppingSliceDeps, type ShoppingSliceResult.
 */
import { notify } from "@/server/modules/notifications/service";
import type { RemoveReport, SaveReport } from "@/server/modules/research/service";
import type { WorkflowJob } from "@/server/modules/workflows/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { advanceShopping, type ShoppingDeps } from "./pipeline";
import { buildShoppingReport } from "./report";
import { shoppingFileName, shoppingMarkdown } from "./report-markdown";
import * as repository from "./repository";
import { shoppingStateSchema, type ShoppingState } from "./state";

/** A slice ends well inside the work's five-minute lease. */
const SLICE_MS = 4 * 60 * 1000;

export type ShoppingSliceDeps = ShoppingDeps & {
  db: Db;
  saveReport: SaveReport;
  removeReport: RemoveReport;
  sliceMs?: number;
  nowMs?: () => number;
};

export type ShoppingSliceResult =
  | "not_running"
  | "lease_lost"
  | "unreadable_state"
  | "done"
  | "needs_input"
  | "failed"
  | "waiting"
  | "handoff";

type Fence = { userId: string; id: string; seq: number; collectionId: string | null };
type FinalEnd = Extract<repository.SliceEnd, { status: "done" | "failed" | "needs_input" }>;

/** Files a finished comparison in Knowledge and returns the document's id. */
async function filedReport(deps: ShoppingSliceDeps, fence: Fence, state: ShoppingState) {
  const report = buildShoppingReport(state);
  if (report === undefined) return undefined;
  const { request } = state.input;
  const { userId, id, seq, collectionId } = fence;
  const isHeld = await withOwner(deps.db, userId, (tx) => repository.holdsFence(tx, { id, seq }));
  if (!isHeld) return undefined;
  const text = shoppingMarkdown({ request, report });
  return await deps.saveReport(userId, { fileName: shoppingFileName(request), text, collectionId });
}

async function finalEndOf(
  deps: ShoppingSliceDeps,
  { fence, state }: { fence: Fence; state: ShoppingState },
): Promise<FinalEnd | undefined> {
  const { phase, failure = "bad_model_output" } = state;
  switch (phase) {
    case "done":
      return { status: "done", documentId: await filedReport(deps, fence, state) };
    case "failed":
      return { status: "failed", failureCode: failure };
    case "needs_input":
      return { status: "needs_input" };
    case "criteria":
    case "search":
    case "read":
      return undefined;
  }
}

function notificationOf(fence: Fence, outcome: repository.SliceEnd) {
  const { userId, id } = fence;
  const base = {
    userId,
    type: "shopping_done",
    priority: "normal",
    reason: "You started this shopping research.",
    dedupeKey: `shopping_done:${id}`,
  } as const;
  if (outcome.status === "done") {
    const { documentId } = outcome;
    const link =
      documentId === undefined ? `/knowledge/shopping/${id}` : `/knowledge/${documentId}`;
    return { ...base, title: "Shopping comparison ready", link };
  }
  if (outcome.status === "needs_input") {
    return {
      ...base,
      title: "Sage needs one answer for your shopping research",
      link: `/knowledge/shopping/${id}`,
    };
  }
  return undefined;
}

async function end(db: Db, fence: Fence, outcome: repository.SliceEnd): Promise<boolean> {
  const { userId, id, seq } = fence;
  return await withOwner(db, userId, async (tx) => {
    const isEnded = await repository.endSlice(tx, { id, seq, outcome });
    const notification = notificationOf(fence, outcome);
    if (isEnded && notification !== undefined) {
      await notify(tx, notification);
    }
    return isEnded;
  });
}

/** A comparison filed just as the run was cancelled is removed again. */
async function discardIfCancelled(deps: ShoppingSliceDeps, fence: Fence, outcome: FinalEnd) {
  const { userId, id } = fence;
  if (outcome.status !== "done") return;
  const { documentId } = outcome;
  if (documentId === undefined) return;
  if (await withOwner(deps.db, userId, (tx) => repository.isCancelled(tx, id))) {
    await deps.removeReport(userId, documentId);
  }
}

async function checkpoint(deps: ShoppingSliceDeps, fence: Fence, state: ShoppingState) {
  const { userId, id, seq } = fence;
  return await withOwner(deps.db, userId, (tx) =>
    repository.saveCheckpoint(tx, { id, seq, state }),
  );
}

/** Steps until the run ends, waits, or the slice time is up. */
async function steps(
  deps: ShoppingSliceDeps,
  { fence, job, start }: { fence: Fence; job: WorkflowJob; start: ShoppingState },
): Promise<ShoppingSliceResult> {
  const { db, sliceMs = SLICE_MS, nowMs = Date.now } = deps;
  const deadline = nowMs() + sliceMs;
  let state = start;
  for (;;) {
    const finalEnd = await finalEndOf(deps, { fence, state });
    if (finalEnd !== undefined) {
      if (await end(db, fence, finalEnd)) return finalEnd.status;
      await discardIfCancelled(deps, fence, finalEnd);
      return "lease_lost";
    }
    if (nowMs() >= deadline) {
      job.resumeAt(new Date(nowMs()));
      return (await end(db, fence, { status: "running" })) ? "handoff" : "lease_lost";
    }
    const step = await advanceShopping(state, deps);
    if (step.kind === "wait") {
      const { resetAt } = step;
      if (!(await end(db, fence, { status: "awaiting_quota", resumeAt: resetAt }))) {
        return "lease_lost";
      }
      job.resumeAt(resetAt);
      return "waiting";
    }
    ({ state } = step);
    if (!(await checkpoint(deps, fence, state)) || !(await job.renewLease())) {
      return "lease_lost";
    }
  }
}

export async function runShoppingSlice(
  deps: ShoppingSliceDeps,
  job: WorkflowJob,
  id: string,
): Promise<ShoppingSliceResult> {
  const { userId } = job;
  const begun = await withOwner(deps.db, userId, (tx) => repository.beginSlice(tx, id));
  if (begun === undefined) {
    // Ended while it waited (cancelled, or finished by an earlier attempt): nothing to do.
    return "not_running";
  }
  const { seq, state: stored, collectionId } = begun;
  const fence = { userId, id, seq, collectionId };
  const { success, data } = shoppingStateSchema.safeParse(stored);
  if (!success) {
    await end(deps.db, fence, { status: "failed", failureCode: "unreadable_state" });
    return "unreadable_state";
  }
  return await steps(deps, { fence, job, start: data });
}
