/**
 * One slice of a research run (ADR-065, the same slice model as background agent runs, ADR-052).
 * Responsibility: take the run's fence, move the pipeline step by step from its stored state,
 * checkpoint after every step (renewing the work's lease), and end the slice as done, failed, a
 * wait for the quota reset, or a handoff to a fresh attempt when the slice time is used up.
 * A worker that lost its fence or lease stops without writing (`lease_lost`).
 * Public: runResearchSlice(deps, job, reportId), type ResearchSliceDeps, type SliceResult.
 */
import type { WorkflowJob } from "@/server/modules/workflows/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { advance, type ResearchDeps } from "./pipeline";
import * as repository from "./repository";
import { researchStateSchema, type ResearchState } from "./state";

/** A slice ends well inside the work's five-minute lease. */
const SLICE_MS = 4 * 60 * 1000;

export type ResearchSliceDeps = ResearchDeps & { db: Db; sliceMs?: number; nowMs?: () => number };

export type SliceResult =
  "not_running" | "lease_lost" | "unreadable_state" | "done" | "failed" | "waiting" | "handoff";

type Fence = { userId: string; id: string; seq: number };

function endOf(
  state: ResearchState,
): Extract<repository.SliceEnd, { status: "done" | "failed" }> | undefined {
  const { phase, failure = "bad_model_output" } = state;
  if (phase === "done") return { status: "done", documentId: undefined };
  if (phase === "failed") return { status: "failed", failureCode: failure };
  return undefined;
}

async function end(db: Db, fence: Fence, outcome: repository.SliceEnd): Promise<boolean> {
  const { userId, id, seq } = fence;
  return await withOwner(db, userId, (tx) => repository.endSlice(tx, { id, seq, outcome }));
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
    const finalEnd = endOf(state);
    if (finalEnd !== undefined) {
      return (await end(db, fence, finalEnd)) ? finalEnd.status : "lease_lost";
    }
    if (nowMs() >= deadline) {
      job.resumeAt(new Date(nowMs()));
      return (await end(db, fence, { status: "running" })) ? "handoff" : "lease_lost";
    }
    const step = await advance(state, deps);
    if (step.kind === "wait") {
      const { resetAt } = step;
      const isEnded = await end(db, fence, { status: "awaiting_quota", resumeAt: resetAt });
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
  const { seq, state: stored } = begun;
  const fence = { userId, id, seq };
  const { success, data } = researchStateSchema.safeParse(stored);
  if (!success) {
    await end(deps.db, fence, { status: "failed", failureCode: "unreadable_state" });
    return "unreadable_state";
  }
  return await steps(deps, { fence, job, start: data });
}
