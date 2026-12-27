/**
 * Run list. Responsibility: the owner's runs newest first, a page at a time, narrowed by tab
 * (filter) and by the activity filters (status, source, date range).
 * Public: listRuns, countFailedRunsSince, countWorkingRuns, RUN_FILTERS, UNFINISHED_RUN_STATUSES, type RunFilter, type RunNarrowing.
 * Takes a transaction from withOwner().
 */
import type { Tx } from "@/server/platform/db/tx";
import {
  cursorTimestamp,
  cursorUuid,
  pageOf,
  type CursorPosition,
  type Page,
} from "@/server/platform/http/pagination";

export type RunView = {
  id: string;
  conversationId: string | null;
  driver: string;
  status: string;
  errorCode: string | null;
  createdAt: string;
  inputTokens: number;
  outputTokens: number;
  stepCount: number;
};

/**
 * Which runs a list shows: all, failed only, work that has not finished (Home, Running work),
 * chat replies (agent), background work (workflows), or runs that called a tool.
 */
export type RunFilter = "all" | "errors" | "running" | "agent" | "workflows" | "tools";

export const RUN_FILTERS: readonly RunFilter[] = [
  "all",
  "errors",
  "running",
  "agent",
  "workflows",
  "tools",
];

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
  profile: string;
  parent_run_id: string | null;
  driver: string;
  status: string;
  error_code: string | null;
  created_at: Date;
  input_tokens: number;
  output_tokens: number;
  step_count: number;
};

/** Activity filters on top of the tab; absent fields do not narrow. */
export type RunNarrowing = {
  status?: RunStatusFilter | undefined;
  source?: "chat" | "background" | undefined;
  /** Runs started at or after this instant. */
  after?: Date | undefined;
  /** Runs started before this instant. */
  before?: Date | undefined;
};

export type RunStatusFilter = "completed" | "failed" | "cancelled" | "unfinished";

/** Runs that failed and started at or after `since`: the Errors tab's newest (sidebar badge). */
export async function countFailedRunsSince(tx: Tx, since: Date): Promise<number> {
  const [row] = await tx<{ count: number }[]>`
    select count(*)::int as count from agent_runs where status = 'failed' and created_at >= ${since}`;
  return row?.count ?? 0;
}

/**
 * Runs the agent is working on now (queued or running): the shell's activity line. Runs waiting
 * for an approval or for quota are not working, so they do not count.
 */
export async function countWorkingRuns(tx: Tx): Promise<number> {
  const [row] = await tx<{ count: number }[]>`
    select count(*)::int as count from agent_runs where status in ('queued', 'running')`;
  return row?.count ?? 0;
}

/** Runs newest first, a page at a time; the cursor is the last (created_at, id) seen. */
export async function listRuns(
  tx: Tx,
  input: {
    limit: number;
    position: CursorPosition | undefined;
    filter: RunFilter;
    narrow?: RunNarrowing;
  },
): Promise<Page<RunView>> {
  const { limit, position, filter, narrow = {} } = input;
  const { status = null, source = null, after = null, before = null } = narrow;
  const driver = source === null ? null : source === "chat" ? "stream" : "workflow";
  const unfinished: string[] = [...UNFINISHED_RUN_STATUSES];
  const { at: cursorAt, id: cursorId } = position ?? {};
  const at = new Date(cursorTimestamp(cursorAt) ?? "9999-12-31T00:00:00.000Z");
  const lastId = cursorUuid(cursorId) ?? "ffffffff-ffff-ffff-ffff-ffffffffffff";
  const rows = await tx<RunRow[]>`
    select r.id, r.conversation_id, r.driver, r.status, r.error_code, r.created_at,
      coalesce(r.state->>'profile', 'general') as profile, r.parent_run_id,
      coalesce((select sum(input_tokens) from agent_steps s where s.run_id = r.id), 0)::int as input_tokens,
      coalesce((select sum(output_tokens) from agent_steps s where s.run_id = r.id), 0)::int as output_tokens,
      (select count(*) from agent_steps s where s.run_id = r.id)::int as step_count
    from agent_runs r
    where (date_trunc('milliseconds', r.created_at), r.id) < (${at}, ${lastId}::uuid)
      and (${filter} = 'all'
        or (${filter} = 'errors' and r.status = 'failed')
        or (${filter} = 'running' and r.status = any(${unfinished}::text[]))
        or (${filter} = 'agent' and r.driver = 'stream')
        or (${filter} = 'workflows' and r.driver = 'workflow')
        or (${filter} = 'tools' and exists
          (select 1 from agent_steps s where s.run_id = r.id and s.kind = 'tool')))
      and (${status}::text is null
        or (${status} = 'unfinished' and r.status = any(${unfinished}::text[]))
        or r.status = ${status})
      and (${driver}::text is null or r.driver = ${driver})
      and (${after}::timestamptz is null or r.created_at >= ${after})
      and (${before}::timestamptz is null or r.created_at < ${before})
    order by date_trunc('milliseconds', r.created_at) desc, r.id desc limit ${limit + 1}`;
  const views = rows.map(
    ({
      id,
      conversation_id: conversationId,
      driver,
      status,
      error_code: errorCode,
      created_at: createdAt,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      step_count: stepCount,
      profile,
      parent_run_id: parentRunId,
    }) => ({
      profile,
      parentRunId,
      id,
      conversationId,
      driver,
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
