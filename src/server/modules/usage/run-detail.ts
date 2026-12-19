/**
 * Run detail. Responsibility: read one run's header (status, timing, tokens, models, taint, the
 * plan changes it made after failed steps) and mark an unfinished run for cancellation. Public: getRunHeader, requestRunCancel, cancelRun.
 * Takes a transaction from withOwner(), so another owner's run is simply not found.
 */
import * as z from "zod/mini";
import { expireRunApprovals } from "@/server/modules/approvals/service";
import { wakeWorkflow } from "@/server/modules/workflows/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import { UNFINISHED_RUN_STATUSES } from "./run-list";
import { unfinishedSubRuns, wakeParentRun } from "./sub-runs";

/** A failed step and the calls planned with it that were not run (ADR-090): ids and statuses only. */
export type PlanChange = { toolId: string; status: string; notRun: string[] };

const MAX_PLAN_CHANGES = 20;
const toolName = z.string().check(z.maxLength(100));
const planChangesSchema = z.array(
  z.object({
    toolId: toolName,
    status: toolName,
    notRun: z.array(toolName).check(z.maxLength(20)),
  }),
);

/** The checkpoint's recorded revisions; none for chat replies, older checkpoints or bad data. */
function planChangesOf(stored: unknown): PlanChange[] {
  const { success, data } = planChangesSchema.safeParse(stored);
  if (!success) return [];
  return data.slice(0, MAX_PLAN_CHANGES).map(({ toolId, status, notRun }) => ({
    toolId,
    status,
    notRun,
  }));
}

export type RunHeader = {
  id: string;
  conversationId: string | null;
  status: string;
  driver: string;
  errorCode: string | null;
  isTainted: boolean;
  /** Chat replies: the classified intent of the owner's message (AGT-1). */
  intent: string | null;
  isCancelRequested: boolean;
  resumeAt: Date | null;
  startedAt: Date;
  updatedAt: Date;
  durationMs: number | null;
  inputTokens: number;
  outputTokens: number;
  models: string[];
  profile: string;
  parentRunId: string | null;
  subRunIds: string[];
  planChanges: PlanChange[];
};

type HeaderRow = {
  id: string;
  conversation_id: string | null;
  status: string;
  driver: string;
  error_code: string | null;
  is_tainted: boolean;
  intent: string | null;
  cancel_requested: boolean;
  resume_at: Date | null;
  created_at: Date;
  updated_at: Date;
  input_tokens: number;
  output_tokens: number;
  models: string[];
  profile: string;
  parent_run_id: string | null;
  sub_run_ids: string[];
  revisions: unknown;
};

function isUnfinished(status: string): boolean {
  return UNFINISHED_RUN_STATUSES.some((unfinished) => unfinished === status);
}

/** One run's header. Throws not found for a missing or foreign run. */
export async function getRunHeader(tx: Tx, runId: string): Promise<RunHeader> {
  const [row] = await tx<HeaderRow[]>`
    select r.id, r.conversation_id, r.status, r.driver, r.error_code, r.is_tainted, r.intent,
      r.cancel_requested, r.resume_at, r.created_at, r.updated_at,
      coalesce((select sum(input_tokens) from agent_steps s where s.run_id = r.id), 0)::int as input_tokens,
      coalesce((select sum(output_tokens) from agent_steps s where s.run_id = r.id), 0)::int as output_tokens,
      coalesce((select array_agg(distinct provider order by provider) from agent_steps s
        where s.run_id = r.id and s.kind = 'model' and s.provider is not null), '{}') as models,
      coalesce(r.state->>'profile', 'general') as profile, r.parent_run_id,
      coalesce((select array_agg(c.id order by c.created_at, c.id) from agent_runs c
        where c.parent_run_id = r.id), '{}') as sub_run_ids,
      r.state->'revisions' as revisions
    from agent_runs r where r.id = ${runId}`;
  if (row === undefined) throw errors.notFound();
  const {
    id,
    conversation_id: conversationId,
    status,
    driver,
    error_code: errorCode,
    is_tainted: isTainted,
    intent,
    cancel_requested: isCancelRequested,
    resume_at: resumeAt,
    created_at: startedAt,
    updated_at: updatedAt,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    models,
    profile,
    parent_run_id: parentRunId,
    sub_run_ids: subRunIds,
    revisions,
  } = row;
  const durationMs = isUnfinished(status)
    ? null
    : Math.max(0, updatedAt.getTime() - startedAt.getTime());
  return {
    id,
    conversationId,
    status,
    driver,
    errorCode,
    isTainted,
    intent,
    isCancelRequested,
    resumeAt,
    startedAt,
    updatedAt,
    durationMs,
    inputTokens,
    outputTokens,
    models,
    profile,
    parentRunId,
    subRunIds,
    planChanges: planChangesOf(revisions),
  };
}

/**
 * Asks an unfinished run to stop. The run's driver checks the flag between steps (architecture
 * 04, cancellation), so the run ends as cancelled at its next checkpoint. A background run that is
 * not working (queued, waiting for quota or for an approval) ends at once; its next attempt finds it
 * ended (ADR-052). The caller closes the run's open approval requests in the same transaction.
 * Repeating the request is harmless. Throws not found for a missing or foreign run and conflict for
 * a finished one.
 */
export async function requestRunCancel(tx: Tx, runId: string): Promise<void> {
  const unfinished: string[] = [...UNFINISHED_RUN_STATUSES];
  const updated = await tx`
    update agent_runs set cancel_requested = true, updated_at = now(), version = version + 1,
      status = case when driver = 'workflow'
          and status in ('queued', 'awaiting_quota', 'awaiting_approval')
        then 'cancelled' else status end,
      resume_at = case when driver = 'workflow'
          and status in ('queued', 'awaiting_quota', 'awaiting_approval')
        then null else resume_at end
    where id = ${runId} and status = any(${unfinished}::text[]) returning id`;
  if (updated.length === 1) {
    // A sub-run cancelled while it waited wakes its parent at once.
    await wakeParentRun(tx, runId);
    return;
  }
  await getRunHeader(tx, runId);
  throw errors.conflict("run_finished", "This run has already finished.");
}

/**
 * The owner's Cancel: marks the run (`requestRunCancel`), closes its open approval requests, and
 * makes its background work due now, so a waiting run, or one whose worker stopped, is settled at
 * the next dispatch rather than when its wait ends. The caller kicks the dispatcher after commit.
 */
export async function cancelRun(tx: Tx, runId: string, now: Date): Promise<void> {
  await requestRunCancel(tx, runId);
  await expireRunApprovals(tx, runId, now);
  await wakeWorkflow(tx, { kind: "agent_run", subjectId: runId });
  // Its sub-runs stop with it (depth limit 1, so this goes one level down).
  for (const subRunId of await unfinishedSubRuns(tx, runId)) {
    await requestRunCancel(tx, subRunId);
    await wakeWorkflow(tx, { kind: "agent_run", subjectId: subRunId });
  }
}
