/**
 * Research module's surface (RSH-1 to RSH-6, ADR-065). Responsibility: start a research run (row
 * plus queued work in one transaction), show runs and reports, cancel, and run one slice of a run
 * for the workflow. Public: estimateFor, startResearch, listResearch, getResearch, cancelResearch,
 * failUnfinishedResearch, reopenFailedResearch, topicChanges, runResearchSlice, type ResearchSliceDeps, type SaveReport,
 * type RemoveReport, type TopicChange.
 * Every function runs in an owner transaction; nothing here reads another owner's rows.
 */
import {
  researchSummarySchema,
  researchViewSchema,
  type ResearchDepth,
  type ResearchEstimate,
  type ResearchSummary,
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
import {
  createdBefore,
  pageOf,
  type Page,
  type PageRequest,
} from "@/server/platform/http/pagination";

export {
  runResearchSlice,
  type RemoveReport,
  type ResearchSliceDeps,
  type SaveReport,
} from "./slice";

export type TopicChange = {
  topic: string;
  latestReportId: string;
  previousFinishedAt: Date;
  newSources: { url: string; title: string }[];
};

function sourcesOf(state: unknown): { url: string; title: string }[] {
  const { success, data } = researchStateSchema.safeParse(state);
  return success ? data.sources.map(({ url, title }) => ({ url, title })) : [];
}

/**
 * For each topic with two finished reports, the sources the latest one cites that the one before
 * it did not (PRO-1, ADR-083). A topic with fewer than two finished reports has nothing to compare.
 */
export async function topicChanges(tx: Tx, topics: readonly string[]): Promise<TopicChange[]> {
  if (topics.length === 0) return [];
  const rows = await repository.latestFinishedPairs(tx, topics);
  const changes: TopicChange[] = [];
  for (let index = 0; index + 1 < rows.length; index += 1) {
    const latest = rows[index];
    const previous = rows[index + 1];
    if (latest === undefined || previous === undefined) continue;
    const { topic, id, state } = latest;
    const { topic: previousTopic, state: previousState, finished_at } = previous;
    if (topic.toLowerCase() !== previousTopic.toLowerCase()) continue;
    const seen = new Set(sourcesOf(previousState).map(({ url }) => url));
    changes.push({
      ...{ topic, latestReportId: id, previousFinishedAt: finished_at },
      newSources: sourcesOf(state).filter(({ url }) => !seen.has(url)),
    });
    index += 1;
  }
  return changes;
}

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

/** One page of runs, newest first, without their reports (B6). */
export async function listResearch(tx: Tx, page: PageRequest): Promise<Page<ResearchSummary>> {
  const { limit, position } = page;
  const rows = await repository.listReports(tx, { limit, before: createdBefore(position) });
  const { items, nextCursor } = pageOf(rows, limit, ({ created_at, id }) => ({
    at: created_at.toISOString(),
    id,
  }));
  return {
    nextCursor,
    items: items.map((row) => parseOutput(researchSummarySchema, toView(row))),
  };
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

/** Queues a run its work gave up on again (dead-letter retry). Returns whether it reopened. */
export async function reopenFailedResearch(tx: Tx, id: string): Promise<boolean> {
  return await repository.reopenFailed(tx, id);
}
