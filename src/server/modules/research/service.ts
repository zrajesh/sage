/**
 * Research module's surface (RSH-1 to RSH-6, ADR-065). Responsibility: start a research run (row
 * plus queued work in one transaction), show runs and reports, cancel, and run one slice of a run
 * for the workflow. Public: estimateFor, startResearch, listResearch, getResearch, cancelResearch,
 * failUnfinishedResearch, runResearchSlice, type ResearchSliceDeps, type SaveReport,
 * type RemoveReport.
 * Every function runs in an owner transaction; nothing here reads another owner's rows.
 */
import {
  researchViewSchema,
  type ResearchDepth,
  type ResearchEstimate,
  type ResearchView,
  type StartResearchInput,
} from "@/contracts/research";
import { collectionExists } from "@/server/modules/knowledge/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import { estimateResearch } from "@/contracts/research-estimate";
import { initialState } from "./pipeline";
import * as repository from "./repository";
import { researchStateSchema, type ResearchState } from "./state";
import { parseOutput } from "@/server/platform/http/output";

export {
  runResearchSlice,
  type RemoveReport,
  type ResearchSliceDeps,
  type SaveReport,
} from "./slice";

const LIST_LIMIT = 50;

export function estimateFor(depth: ResearchDepth): ResearchEstimate {
  return estimateResearch(depth);
}

export async function startResearch(
  tx: Tx,
  { userId, input }: { userId: string; input: StartResearchInput },
): Promise<string> {
  const { topic, depth, monitorWeekly, collectionId } = input;
  if (collectionId !== undefined && !(await collectionExists(tx, collectionId))) {
    throw errors.invalidInput("That collection does not exist.", { fields: ["collectionId"] });
  }
  const id = uuidv7();
  const { tokens: estimatedTokens } = estimateResearch(depth);
  const state = initialState(topic, depth);
  const report = { id, userId, topic, depth, state, estimatedTokens, monitorWeekly };
  await repository.insertReport(tx, { ...report, collectionId });
  await enqueueWorkflow(tx, {
    userId,
    kind: "research_run",
    subjectId: id,
    input: { reportId: id },
  });
  return id;
}

/** The stored state, or a failed placeholder when it no longer reads (never trusted unchecked). */
function stateOf(row: repository.ReportRow): ResearchState | undefined {
  const { success, data } = researchStateSchema.safeParse(row.state);
  return success ? data : undefined;
}

function toView(row: repository.ReportRow): ResearchView {
  const { id, topic, depth, status, estimated_tokens, resume_at, failure_code } = row;
  const { document_id, monitor_weekly, created_at, finished_at } = row;
  const state = stateOf(row);
  const { phase = "failed", plan, sources = [], facts = [], skipped = [], report } = state ?? {};
  return parseOutput(researchViewSchema, {
    ...{ id, topic, depth, status, step: phase, questions: plan?.questions ?? [] },
    ...{ sourcesFound: sources.length, estimatedTokens: estimated_tokens },
    resumeAt: resume_at?.toISOString() ?? null,
    failureCode: failure_code ?? (state === undefined ? "unreadable_state" : null),
    ...{ documentId: document_id, monitorWeekly: monitor_weekly },
    createdAt: created_at.toISOString(),
    finishedAt: finished_at?.toISOString() ?? null,
    report: report === undefined ? null : { ...report, facts, sources, skipped },
  });
}

export async function listResearch(tx: Tx): Promise<ResearchView[]> {
  return (await repository.listReports(tx, LIST_LIMIT)).map(toView);
}

export async function getResearch(tx: Tx, id: string): Promise<ResearchView> {
  const row = await repository.findReport(tx, id);
  if (row === undefined) {
    throw errors.notFound();
  }
  return toView(row);
}

/** Cancels a run that has not ended; asking again after it ended is a conflict. */
export async function cancelResearch(tx: Tx, id: string): Promise<void> {
  if (await repository.requestCancel(tx, id)) {
    return;
  }
  if ((await repository.findReport(tx, id)) === undefined) {
    throw errors.notFound();
  }
  throw errors.conflict("research_ended", "This research has already ended.");
}

/** Marks a run failed when no attempt will continue it; a run that already ended is left as it is. */
export async function failUnfinishedResearch(tx: Tx, id: string): Promise<void> {
  await repository.failUnfinished(tx, id, "retries_exhausted");
}
