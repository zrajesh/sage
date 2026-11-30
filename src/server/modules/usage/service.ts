/**
 * Usage and trace recording. Responsibility: persist one agent step and its usage record in the
 * same transaction, and list recent steps for the activity screen with cursor pagination.
 * Public: recordModelStep, listRunSteps, usageTotals. Takes a transaction from withOwner().
 * Step payloads hold ids and counts only; message content stays in conversation tables.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import {
  cursorTimestamp,
  cursorUuid,
  pageOf,
  type CursorPosition,
  type Page,
} from "@/server/platform/http/pagination";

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
  inputTokens: number;
  outputTokens: number;
};

type StepRow = {
  id: string;
  sequence: number;
  kind: string;
  status: string;
  provider: string | null;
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
    select id, sequence, kind, status, provider, input_tokens, output_tokens from agent_steps
    where run_id = ${runId} and sequence > ${after} order by sequence limit ${limit + 1}`;
  const views = rows.map(
    ({
      id,
      sequence,
      kind,
      status,
      provider,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    }) => ({
      id,
      sequence,
      kind,
      status,
      provider,
      inputTokens,
      outputTokens,
    }),
  );
  return pageOf(views, limit, ({ sequence }) => ({ sequence }));
}

export type UsageTotals = { requests: number; inputTokens: number; outputTokens: number };

export async function usageTotals(tx: Tx, since: Date): Promise<UsageTotals> {
  const [row = { requests: 0, input: 0, output: 0 }] = await tx<
    { requests: number; input: number; output: number }[]
  >`
    select count(*)::int as requests, coalesce(sum(input_tokens), 0)::int as input, coalesce(sum(output_tokens), 0)::int as output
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
};

/** Records one finished chat reply as a run, with its model step and usage when a model answered. */
export async function recordRunSummary(tx: Tx, summary: RunSummary): Promise<void> {
  const { userId, conversationId, status, errorCode, model, latencyMs } = summary;
  const { runId = uuidv7() } = summary;
  await tx`
    insert into agent_runs (id, user_id, conversation_id, status, driver, error_code)
    values (${runId}, ${userId}, ${conversationId ?? null}, ${status}, 'stream', ${errorCode})`;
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
}

export type RunView = {
  id: string;
  conversationId: string | null;
  status: string;
  errorCode: string | null;
  createdAt: string;
  inputTokens: number;
  outputTokens: number;
  stepCount: number;
};

/** Which runs a list shows: all, failed only, or work that has not finished (Home, Running work). */
export type RunFilter = "all" | "errors" | "running";

/** Statuses of a run that has not finished yet (architecture 04, run states). */
export const UNFINISHED_RUN_STATUSES = [
  "queued",
  "running",
  "awaiting_approval",
  "awaiting_quota",
] as const;

type RunRow = {
  id: string;
  conversation_id: string | null;
  status: string;
  error_code: string | null;
  created_at: Date;
  input_tokens: number;
  output_tokens: number;
  step_count: number;
};

/** Runs newest first, a page at a time; the cursor is the last (created_at, id) seen. */
export async function listRuns(
  tx: Tx,
  input: { limit: number; position: CursorPosition | undefined; filter: RunFilter },
): Promise<Page<RunView>> {
  const { limit, position, filter } = input;
  const unfinished: string[] = [...UNFINISHED_RUN_STATUSES];
  const { at: cursorAt, id: cursorId } = position ?? {};
  const at = new Date(cursorTimestamp(cursorAt) ?? "9999-12-31T00:00:00.000Z");
  const lastId = cursorUuid(cursorId) ?? "ffffffff-ffff-ffff-ffff-ffffffffffff";
  const rows = await tx<RunRow[]>`
    select r.id, r.conversation_id, r.status, r.error_code, r.created_at,
      coalesce((select sum(input_tokens) from agent_steps s where s.run_id = r.id), 0)::int as input_tokens,
      coalesce((select sum(output_tokens) from agent_steps s where s.run_id = r.id), 0)::int as output_tokens,
      (select count(*) from agent_steps s where s.run_id = r.id)::int as step_count
    from agent_runs r
    where (date_trunc('milliseconds', r.created_at), r.id) < (${at}, ${lastId}::uuid)
      and (${filter} = 'all'
        or (${filter} = 'errors' and r.status = 'failed')
        or (${filter} = 'running' and r.status = any(${unfinished}::text[])))
    order by date_trunc('milliseconds', r.created_at) desc, r.id desc limit ${limit + 1}`;
  const views = rows.map(
    ({
      id,
      conversation_id: conversationId,
      status,
      error_code: errorCode,
      created_at: createdAt,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      step_count: stepCount,
    }) => ({
      id,
      conversationId,
      status,
      errorCode,
      createdAt: createdAt.toISOString(),
      inputTokens,
      outputTokens,
      stepCount,
    }),
  );
  return pageOf(views, limit, ({ createdAt, id }) => ({ at: createdAt, id }));
}
