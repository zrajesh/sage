/**
 * One slice of a research run (ADR-065, the same slice model as background agent runs, ADR-052).
 * Responsibility: take the run's fence, move the pipeline step by step from its stored state,
 * checkpoint after every step (renewing the work's lease), and end the slice as done, failed, a
 * wait for the quota reset, or a handoff to a fresh attempt when the slice time is used up.
 * A finished report is filed in Knowledge before the run ends as done, and the owner is notified in
 * the same transaction that ends it (RSH-5, design 04 section 13). Filing again after a crash finds
 * the same document. A run cancelled before filing files nothing; one cancelled while its report
 * was being filed has that document removed again, so a cancelled run leaves no report. A worker that lost its fence or lease stops without writing (`lease_lost`).
 * Public: runResearchSlice(deps, job, reportId), type ResearchSliceDeps, type SaveReport,
 * type RemoveReport, type SliceResult.
 */
import { notify } from "@/server/modules/notifications/service";
import type { WorkflowJob } from "@/server/modules/workflows/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { advance, type ResearchDeps } from "./pipeline";
import { reportFileName, reportMarkdown } from "./report-markdown";
import * as repository from "./repository";
import { researchStateSchema, type ResearchState } from "./state";

/** A slice ends well inside the work's five-minute lease. */
const SLICE_MS = 4 * 60 * 1000;

/** Files the report text in Knowledge and returns the document's id. */
export type SaveReport = (
  userId: string,
  input: { fileName: string; text: string; collectionId: string | null },
) => Promise<string>;

/** Deletes a filed report document. */
export type RemoveReport = (userId: string, documentId: string) => Promise<void>;

export type ResearchSliceDeps = ResearchDeps & {
  db: Db;
  saveReport: SaveReport;
  removeReport: RemoveReport;
  sliceMs?: number;
  nowMs?: () => number;
};

export type SliceResult =
  "not_running" | "lease_lost" | "unreadable_state" | "done" | "failed" | "waiting" | "handoff";

type Fence = { userId: string; id: string; seq: number; collectionId: string | null };

/** Files a finished report in Knowledge (the run then ends as done); undefined if not finished. */
async function filedReport(
  deps: ResearchSliceDeps,
  { fence, state }: { fence: Fence; state: ResearchState },
): Promise<string | undefined> {
  const { phase, topic, report, sources, facts } = state;
  if (phase !== "done" || report === undefined) return undefined;
  const { userId, id, seq, collectionId } = fence;
  const isHeld = await withOwner(deps.db, userId, (tx) => repository.holdsFence(tx, { id, seq }));
  if (!isHeld) return undefined;
  const text = reportMarkdown({ topic, report, sources, facts });
  return await deps.saveReport(userId, { fileName: reportFileName(topic), text, collectionId });
}

function endOf(
  state: ResearchState,
  documentId: string | undefined,
): Extract<repository.SliceEnd, { status: "done" | "failed" }> | undefined {
  const { phase, failure = "bad_model_output" } = state;
  if (phase === "done") return { status: "done", documentId };
  if (phase === "failed") return { status: "failed", failureCode: failure };
  return undefined;
}

async function end(
  db: Db,
  { fence, outcome, topic }: { fence: Fence; outcome: repository.SliceEnd; topic?: string },
): Promise<boolean> {
  const { userId, id, seq } = fence;
  return await withOwner(db, userId, async (tx) => {
    const isEnded = await repository.endSlice(tx, { id, seq, outcome });
    if (isEnded && outcome.status === "done") {
      const { documentId } = outcome;
      await notify(tx, {
        userId,
        type: "research_done",
        priority: "normal",
        title: `Research report ready: ${topic ?? "your research"}`,
        reason: "You started this research.",
        link: documentId === undefined ? "/knowledge" : `/knowledge/${documentId}`,
        dedupeKey: `research_done:${id}`,
      });
    }
    return isEnded;
  });
}

/** A report filed just as the run was cancelled is removed again. */
async function discardIfCancelled(
  deps: ResearchSliceDeps,
  { fence, documentId }: { fence: Fence; documentId: string | undefined },
): Promise<void> {
  const { userId, id } = fence;
  if (documentId === undefined) return;
  if (await withOwner(deps.db, userId, (tx) => repository.isCancelled(tx, id))) {
    await deps.removeReport(userId, documentId);
  }
}

async function checkpoint(deps: ResearchSliceDeps, fence: Fence, state: ResearchState) {
  const { userId, id, seq } = fence;
  return await withOwner(deps.db, userId, (tx) =>
    repository.saveCheckpoint(tx, { id, seq, state }),
  );
}

/** Steps until the run ends, waits, or the slice time is up. */
async function steps(
  deps: ResearchSliceDeps,
  { fence, job, start }: { fence: Fence; job: WorkflowJob; start: ResearchState },
): Promise<SliceResult> {
  const { db, sliceMs = SLICE_MS, nowMs = Date.now } = deps;
  const deadline = nowMs() + sliceMs;
  let state = start;
  for (;;) {
    const documentId = await filedReport(deps, { fence, state });
    const finalEnd = endOf(state, documentId);
    if (finalEnd !== undefined) {
      const { topic } = state;
      if (await end(db, { fence, outcome: finalEnd, topic })) return finalEnd.status;
      await discardIfCancelled(deps, { fence, documentId });
      return "lease_lost";
    }
    if (nowMs() >= deadline) {
      job.resumeAt(new Date(nowMs()));
      return (await end(db, { fence, outcome: { status: "running" } })) ? "handoff" : "lease_lost";
    }
    const step = await advance(state, deps);
    if (step.kind === "wait") {
      const { resetAt } = step;
      const isEnded = await end(db, {
        fence,
        outcome: { status: "awaiting_quota", resumeAt: resetAt },
      });
      if (!isEnded) return "lease_lost";
      job.resumeAt(resetAt);
      return "waiting";
    }
    ({ state } = step);
    if (!(await checkpoint(deps, fence, state)) || !(await job.renewLease())) {
      return "lease_lost";
    }
  }
}

export async function runResearchSlice(
  deps: ResearchSliceDeps,
  job: WorkflowJob,
  id: string,
): Promise<SliceResult> {
  const { userId } = job;
  const begun = await withOwner(deps.db, userId, (tx) => repository.beginSlice(tx, id));
  if (begun === undefined) {
    // Ended while it waited (cancelled, or finished by an earlier attempt): nothing to do.
    return "not_running";
  }
  const { seq, state: stored, collectionId } = begun;
  const fence = { userId, id, seq, collectionId };
  const { success, data } = researchStateSchema.safeParse(stored);
  if (!success) {
    await end(deps.db, { fence, outcome: { status: "failed", failureCode: "unreadable_state" } });
    return "unreadable_state";
  }
  return await steps(deps, { fence, job, start: data });
}
