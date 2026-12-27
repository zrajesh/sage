/**
 * Usage and trace recording. Responsibility: persist one agent step and its usage record in the
 * same transaction, and list recent steps for the activity screen with cursor pagination.
 * Public: recordModelStep, recordRunSummary, ensureStreamRun, listRunSteps, usageTotals, listRuns, replyUsageOf, and the background-run
 * functions of background-runs.ts and sub-runs.ts, and the run statistics of run-stats.ts. Takes a transaction from withOwner().
 * Step payloads hold ids and counts only; message content stays in conversation tables.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import type { RunIntent } from "@/server/platform/db/schema/agent";
import type { Tx } from "@/server/platform/db/tx";
export { countFailedRunsSince, countWorkingRuns, listRuns, type RunView } from "./run-list";
export { replyUsageOf, type RouteTokens } from "./reply-usage";
export {
  medianReplyMs,
  modelUseByTier,
  runOutcomes,
  runsPerDay,
  type DailyRuns,
  type RunOutcomes,
  type TierUse,
  workflowSlicesSince,
} from "./run-stats";
export {
  beginRunSlice,
  CHAT_HISTORY_SOURCE,
  endAbandonedRun,
  endRunSlice,
  failUnfinishedRun,
  isChatTainted,
  isRunCancelRequested,
  latestChatRun,
  loadBackgroundRun,
  recordRunStep,
  reopenFailedRun,
  saveRunCheckpoint,
  startBackgroundRun,
  streamRunConversation,
  type ChatRun,
  type StoredRun,
} from "./background-runs";
export {
  findSubRun,
  hasSubRun,
  startSubRun,
  subRunReport,
  unfinishedSubRuns,
  settleRunEnd,
  wakeParentRun,
  type SubRun,
} from "./sub-runs";
import { pageOf, type CursorPosition, type Page } from "@/server/platform/http/pagination";

export type ModelStepRecord = {
  userId: string;
  runId: string;
  sequence: number;
  routeKey: string;
  tier: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  status: "ok" | "error";
};

export async function recordModelStep(tx: Tx, step: ModelStepRecord): Promise<void> {
  const { userId, runId, sequence, routeKey, tier, inputTokens, outputTokens, latencyMs, status } =
    step;
  await tx`
    insert into agent_steps (id, user_id, run_id, sequence, kind, provider, input_tokens, output_tokens, latency_ms, status)
    values (${uuidv7()}, ${userId}, ${runId}, ${sequence}, 'model', ${routeKey}, ${inputTokens}, ${outputTokens}, ${latencyMs}, ${status})`;
  await tx`
    insert into usage_records (id, user_id, run_id, route_key, tier, input_tokens, output_tokens, latency_ms)
    values (${uuidv7()}, ${userId}, ${runId}, ${routeKey}, ${tier}, ${inputTokens}, ${outputTokens}, ${latencyMs})`;
}

export type StepView = {
  id: string;
  sequence: number;
  kind: string;
  status: string;
  provider: string | null;
  toolId: string | null;
  outcome: string | null;
  latencyMs: number | null;
  inputTokens: number;
  outputTokens: number;
};

type StepRow = {
  id: string;
  sequence: number;
  kind: string;
  status: string;
  provider: string | null;
  tool_id: string | null;
  outcome: string | null;
  latency_ms: number | null;
  input_tokens: number;
  output_tokens: number;
};

/** Steps of one run in order, a page at a time. The cursor is the last sequence number seen. */
export async function listRunSteps(
  tx: Tx,
  input: { runId: string; limit: number; position: CursorPosition | undefined },
): Promise<Page<StepView>> {
  const { runId, limit, position } = input;
  const { sequence } = position ?? {};
  const after = typeof sequence === "number" && Number.isSafeInteger(sequence) ? sequence : -1;
  const rows = await tx<StepRow[]>`
    select id, sequence, kind, status, provider, content->>'toolId' as tool_id,
      content->>'outcome' as outcome, latency_ms, input_tokens, output_tokens
    from agent_steps where run_id = ${runId} and sequence > ${after}
    order by sequence limit ${limit + 1}`;
  const views = rows.map(
    ({
      tool_id: toolId,
      latency_ms: latencyMs,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      ...rest
    }) => ({ ...rest, toolId, latencyMs, inputTokens, outputTokens }),
  );
  return pageOf(views, limit, ({ sequence }) => ({ sequence }));
}

export type UsageTotals = { requests: number; inputTokens: number; outputTokens: number };

export async function usageTotals(tx: Tx, since: Date): Promise<UsageTotals> {
  const [row = { requests: 0, input: 0, output: 0 }] = await tx<
    { requests: number; input: number; output: number }[]
  >`
    select coalesce(sum(call_count), 0)::int as requests, coalesce(sum(input_tokens), 0)::int as input, coalesce(sum(output_tokens), 0)::int as output
    from usage_records where created_at >= ${since}`;
  const { requests, input, output } = row;
  return { requests, inputTokens: input, outputTokens: output };
}

export type RunSummary = {
  /** Set when the run's id was already used (for example by its tool calls' audit rows). */
  runId?: string | undefined;
  userId: string;
  conversationId: string | undefined;
  status: "completed" | "failed" | "cancelled" | "awaiting_quota";
  errorCode: string | null;
  model: { routeKey: string; tier: string; inputTokens: number; outputTokens: number } | null;
  latencyMs: number;
  /** Milliseconds until the reply's first words were sent; only when a model answered. */
  replyStartMs?: number | undefined;
  /** Tool calls the reply made, in order; recorded as tool steps after the model step. */
  tools?: readonly ToolStepRecord[] | undefined;
  /** The reply read untrusted content (document passages). */
  isTainted?: boolean | undefined;
  /** The classified intent of the owner's message (AGT-1). */
  intent?: RunIntent | undefined;
};

/** One tool call of a run: ids and outcome only, never its input or output (no personal content). */
export type ToolStepRecord = {
  toolId: string;
  outcome: "succeeded" | "failed" | "refused" | "needs_approval";
  durationMs: number;
};

const STEP_STATUS: Record<ToolStepRecord["outcome"], "ok" | "error" | "skipped"> = {
  succeeded: "ok",
  failed: "error",
  refused: "skipped",
  needs_approval: "skipped",
};

async function recordToolSteps(
  tx: Tx,
  input: { userId: string; runId: string; first: number; tools: readonly ToolStepRecord[] },
): Promise<void> {
  const { userId, runId, first, tools } = input;
  for (const [index, { toolId, outcome, durationMs }] of tools.entries()) {
    await tx`
      insert into agent_steps (id, user_id, run_id, sequence, kind, latency_ms, status, content)
      values (${uuidv7()}, ${userId}, ${runId}, ${first + index}, 'tool', ${durationMs},
        ${STEP_STATUS[outcome]}, ${tx.json({ toolId, outcome })})`;
  }
}

/**
 * Opens the run of a chat reply before the reply ends, for a tool call that must wait for the
 * owner's approval (the request refers to its run). recordRunSummary completes it.
 */
export async function ensureStreamRun(
  tx: Tx,
  run: { runId: string; userId: string; conversationId: string },
): Promise<void> {
  const { runId, userId, conversationId } = run;
  await tx`
    insert into agent_runs (id, user_id, conversation_id, status, driver)
    values (${runId}, ${userId}, ${conversationId}, 'running', 'stream') on conflict (id) do nothing`;
}

/**
 * Records one finished chat reply as a run, with its model step and usage when a model answered,
 * then its tool steps. The run is written when the reply ends, so its start is backdated by the
 * reply's duration and updated_at marks the end (run detail shows the difference as duration).
 */
export async function recordRunSummary(tx: Tx, summary: RunSummary): Promise<void> {
  const { userId, conversationId, status, errorCode, model, latencyMs } = summary;
  const { runId = uuidv7(), tools = [], isTainted = false, intent = null } = summary;
  const { replyStartMs } = summary;
  const durationMs = Math.max(0, Math.round(latencyMs));
  const replyStart = replyStartMs === undefined ? null : Math.max(0, Math.round(replyStartMs));
  await tx`
    insert into agent_runs (id, user_id, conversation_id, status, driver, error_code, is_tainted, intent,
      reply_start_ms, created_at, updated_at)
    values (${runId}, ${userId}, ${conversationId ?? null}, ${status}, 'stream', ${errorCode}, ${isTainted},
      ${intent}, ${replyStart}, now() - make_interval(secs => ${durationMs / 1000}), now())
    on conflict (id) do update set status = excluded.status, error_code = excluded.error_code,
      is_tainted = excluded.is_tainted, intent = excluded.intent, reply_start_ms = excluded.reply_start_ms,
      created_at = excluded.created_at, updated_at = now()`;
  if (model !== null) {
    const { routeKey, tier, inputTokens, outputTokens } = model;
    await recordModelStep(tx, {
      userId,
      runId,
      sequence: 1,
      routeKey,
      tier,
      inputTokens,
      outputTokens,
      latencyMs,
      status: "ok",
    });
  }
  await recordToolSteps(tx, { userId, runId, first: model === null ? 1 : 2, tools });
}
