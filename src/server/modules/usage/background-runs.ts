/**
 * Background agent runs (architecture 04 section 5, architecture 07 section 4; ADR-052).
 * Responsibility: the stored side of a run that a workflow drives. A run is created with its first
 * checkpoint and its workflow record in one transaction; each step's checkpoint is written fenced by
 * a sequence number, so a worker that lost its lease cannot overwrite a newer checkpoint; the run's
 * status follows the loop's outcome (awaiting quota keeps the time it resumes).
 * Public: startBackgroundRun, insertWorkflowRun, loadBackgroundRun, beginRunSlice, saveRunCheckpoint, endRunSlice,
 * isRunCancelRequested, recordRunStep, latestChatRun, failUnfinishedRun, endAbandonedRun, reopenFailedRun,
 * isChatTainted, CHAT_HISTORY_SOURCE.
 */
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import type { ChatMessage, DataClass } from "@/server/platform/llm/types";
import type { AgentOutcome, RunState } from "@/server/agent/types";
import { newRunState, type ProfileId } from "@/server/agent/types";
import { parseRunState } from "./run-state-schema";

const MAX_ATTEMPTS = 5;

/**
 * Creates a workflow-driven run with its first checkpoint and queues its workflow in the caller's
 * transaction. Returns the run's id.
 */
export async function startBackgroundRun(
  tx: Tx,
  input: {
    userId: string;
    messages: ChatMessage[];
    conversationId?: string;
    explicitRequest?: boolean;
    /** Acting tools the owner's own message asks for (ADR-089). */
    requestedTools?: string[];
    /** Web addresses in the owner's own messages (ADR-171). */
    ownerUrls?: string[];
    dataClass?: DataClass;
    profile?: ProfileId;
    /** Untrusted sources already in `messages` (an earlier tainted reply of the chat). */
    taintedBy?: string[];
  },
): Promise<string> {
  const { userId, messages, conversationId, explicitRequest = false } = input;
  const {
    requestedTools = [],
    ownerUrls = [],
    dataClass = "personal",
    profile = "general",
    taintedBy = [],
  } = input;
  const runId = uuidv7();
  const state = newRunState({
    runId,
    userId,
    messages,
    explicitRequest,
    requestedTools,
    ownerUrls,
    dataClass,
    profile,
    taintedBy,
  });
  await insertWorkflowRun(tx, { state, conversationId: conversationId ?? null });
  return runId;
}

/**
 * Inserts a workflow-driven run with `state` as its first checkpoint and queues its workflow. A
 * sub-run names its parent and the parent's delegate call (`delegationKey`).
 */
export async function insertWorkflowRun(
  tx: Tx,
  run: {
    state: RunState;
    conversationId: string | null;
    parent?: { runId: string; delegationKey: string };
  },
): Promise<void> {
  const { state, conversationId, parent } = run;
  const { runId, userId, isTainted } = state;
  const { runId: parentRunId = null, delegationKey = null } = parent ?? {};
  await tx`
    insert into agent_runs (
      id, user_id, conversation_id, parent_run_id, delegation_key, status, driver, is_tainted, state)
    values (${runId}, ${userId}, ${conversationId}, ${parentRunId},
      ${delegationKey}, 'queued', 'workflow', ${isTainted}, ${tx.json(state)})`;
  await enqueueWorkflow(tx, {
    userId,
    kind: "agent_run",
    subjectId: runId,
    input: { runId },
    maxAttempts: MAX_ATTEMPTS,
  });
}

export type StoredRun = {
  status: string;
  state: RunState;
  checkpointSeq: number;
  /** The chat the run answers in, when it was handed off from one. */
  conversationId: string | null;
};

type StoredRow = {
  status: string;
  state: unknown;
  checkpoint_seq: number;
  driver: string;
  conversation_id: string | null;
};

/** The run as last checkpointed; undefined when it is missing or not workflow-driven. */
export async function loadBackgroundRun(tx: Tx, runId: string): Promise<StoredRun | undefined> {
  const [row] = await tx<StoredRow[]>`
    select status, state, checkpoint_seq, driver, conversation_id from agent_runs where id = ${runId}`;
  if (row?.driver !== "workflow") {
    return undefined;
  }
  const { status, state, checkpoint_seq: checkpointSeq, conversation_id: conversationId } = row;
  const parsed = parseRunState(state);
  return parsed === undefined
    ? undefined
    : { status, state: parsed, checkpointSeq, conversationId };
}

/**
 * Marks the run as running for a new slice and takes the checkpoint fence. Returns the sequence the
 * slice writes against, or undefined when the run already ended (cancelled while it waited).
 */
export async function beginRunSlice(tx: Tx, runId: string): Promise<number | undefined> {
  const rows = await tx<{ checkpoint_seq: number }[]>`
    update agent_runs
    set status = 'running', resume_at = null, error_code = null, checkpoint_seq = checkpoint_seq + 1,
      updated_at = now()
    where id = ${runId} and status in ('queued', 'running', 'awaiting_quota', 'awaiting_approval')
    returning checkpoint_seq`;
  return rows[0]?.checkpoint_seq;
}

/**
 * Saves a step's checkpoint if this slice still holds the fence. Returns false when a newer slice
 * took over the run; the caller must stop.
 */
export async function saveRunCheckpoint(
  tx: Tx,
  checkpoint: { runId: string; seq: number; state: RunState },
): Promise<boolean> {
  const { runId, seq, state } = checkpoint;
  const { isTainted } = state;
  const rows = await tx`
    update agent_runs set state = ${tx.json(state)}, is_tainted = ${isTainted}, updated_at = now()
    where id = ${runId} and checkpoint_seq = ${seq} and status = 'running'
    returning id`;
  return rows.length === 1;
}

type EndOfSlice = { status: string; errorCode: string | null; resumeAt: Date | null };

function endOf(outcome: AgentOutcome): EndOfSlice {
  const { status } = outcome;
  switch (status) {
    case "completed":
    case "cancelled":
      return { status, errorCode: null, resumeAt: null };
    case "failed": {
      const { reason } = outcome;
      return { status, errorCode: reason, resumeAt: null };
    }
    case "limit_reached": {
      const { limit } = outcome;
      return { status: "failed", errorCode: `limit_${limit}`, resumeAt: null };
    }
    case "awaiting_quota": {
      const { resetAt, reason = null } = outcome;
      return { status, errorCode: reason, resumeAt: resetAt };
    }
    case "awaiting_approval":
      return { status, errorCode: null, resumeAt: null };
    case "awaiting_subrun":
      // The run's work goes on in its sub-run; it continues when that ends (ADR-085).
      return { status: "running", errorCode: null, resumeAt: null };
    case "handoff":
      return { status: "queued", errorCode: null, resumeAt: null };
    default: {
      const unknown: never = status;
      throw new Error(`Unknown outcome ${String(unknown)}`);
    }
  }
}

/** Records how a slice ended, if this slice still holds the fence. Returns whether it applied. */
export async function endRunSlice(
  tx: Tx,
  slice: { runId: string; seq: number; outcome: AgentOutcome },
): Promise<boolean> {
  const { runId, seq, outcome } = slice;
  const { status, errorCode, resumeAt } = endOf(outcome);
  const rows = await tx`
    update agent_runs
    set status = ${status}, error_code = ${errorCode}, resume_at = ${resumeAt}, updated_at = now()
    where id = ${runId} and checkpoint_seq = ${seq} and status = 'running'
    returning id`;
  return rows.length === 1;
}

/** Whether the owner asked the run to stop. A run that is gone counts as stopped. */
export async function isRunCancelRequested(tx: Tx, runId: string): Promise<boolean> {
  const [row] = await tx<{ cancel_requested: boolean }[]>`
    select cancel_requested from agent_runs where id = ${runId}`;
  return row?.cancel_requested ?? true;
}

/**
 * Records a model or tool step of a workflow-driven run, numbered after the run's last step.
 * Returns false, recording nothing, when a newer slice took the run over.
 */
export async function recordRunStep(
  tx: Tx,
  step: {
    userId: string;
    runId: string;
    /** The slice's checkpoint fence; a stale worker's step is not recorded. */
    seq: number;
    kind: "model" | "tool";
    status: "ok" | "error" | "skipped";
    latencyMs: number;
    /** Model steps: the route and tier used, for the usage record. */
    route?: { routeKey: string; tier: string };
    tokens?: { input: number; output: number };
    content?: Record<string, string>;
  },
): Promise<boolean> {
  const { userId, runId, seq, kind, status, latencyMs, route, content = null } = step;
  const { tokens = { input: 0, output: 0 } } = step;
  const provider = route?.routeKey ?? null;
  const { input, output } = tokens;
  // The run's row lock orders concurrent writers, so step numbers stay unique.
  const held = await tx`
    select id from agent_runs where id = ${runId} and checkpoint_seq = ${seq} for update`;
  if (held.length === 0) {
    return false;
  }
  await tx`
    insert into agent_steps (id, user_id, run_id, sequence, kind, provider, input_tokens, output_tokens, latency_ms, status, content)
    values (${uuidv7()}, ${userId}, ${runId},
      (select coalesce(max(sequence), 0) + 1 from agent_steps where run_id = ${runId}),
      ${kind}, ${provider}, ${input}, ${output}, ${latencyMs}, ${status},
      ${content === null ? null : tx.json(content)})`;
  if (route !== undefined) {
    const { routeKey, tier } = route;
    await tx`
      insert into usage_records (id, user_id, run_id, route_key, tier, input_tokens, output_tokens, latency_ms)
      values (${uuidv7()}, ${userId}, ${runId}, ${routeKey}, ${tier}, ${input}, ${output}, ${latencyMs})`;
  }
  return true;
}

export type ChatRun = {
  id: string;
  status: string;
  /** Why a waiting run waits: "rate_limited" for a connected service, otherwise model quota. */
  errorCode: string | null;
  resumeAt: Date | null;
  createdAt: Date;
};

/** Marks content of a chat's earlier replies as an untrusted source (security 06, taint rules). */
export const CHAT_HISTORY_SOURCE = "chat.history";

/**
 * True when a reply or run of this chat read untrusted content: its words are in the chat's history
 * now, so every later turn and handoff of the chat is tainted too (audit S1).
 */
export async function isChatTainted(tx: Tx, conversationId: string): Promise<boolean> {
  const rows = await tx`
    select 1 from agent_runs where conversation_id = ${conversationId} and is_tainted limit 1`;
  return rows.length === 1;
}

/** The newest background run handed off from this chat, if any. */
export async function latestChatRun(tx: Tx, conversationId: string): Promise<ChatRun | undefined> {
  const [row] = await tx<
    {
      id: string;
      status: string;
      error_code: string | null;
      resume_at: Date | null;
      created_at: Date;
    }[]
  >`
    select id, status, error_code, resume_at, created_at from agent_runs
    where conversation_id = ${conversationId} and driver = 'workflow'
    order by created_at desc, id desc limit 1`;
  if (row === undefined) {
    return undefined;
  }
  const { id, status, error_code: errorCode, resume_at: resumeAt, created_at: createdAt } = row;
  return { id, status, errorCode, resumeAt, createdAt };
}

/**
 * Ends a run that can no longer go on (its work failed for good) as failed with this code, unless
 * it already ended. Returns whether it changed.
 */
export async function failUnfinishedRun(
  tx: Tx,
  runId: string,
  errorCode: string,
): Promise<boolean> {
  const rows = await tx`
    update agent_runs set status = 'failed', error_code = ${errorCode}, resume_at = null,
      updated_at = now()
    where id = ${runId} and status in ('queued', 'running', 'awaiting_quota', 'awaiting_approval')
    returning id`;
  return rows.length === 1;
}

/**
 * Ends a run whose last worker stopped without finishing: cancelled when the owner asked for that,
 * otherwise failed with `lease_expired`. Returns whether it changed.
 */
export async function endAbandonedRun(tx: Tx, runId: string): Promise<boolean> {
  const rows = await tx`
    update agent_runs
    set status = case when cancel_requested then 'cancelled' else 'failed' end,
      error_code = case when cancel_requested then null else 'lease_expired' end,
      resume_at = null, updated_at = now()
    where id = ${runId} and status in ('queued', 'running', 'awaiting_quota', 'awaiting_approval')
    returning id`;
  return rows.length === 1;
}

/** Codes a run is failed with when its background work, not the run itself, gave up. */
const WORK_FAILURE_CODES = ["retries_exhausted", "lease_expired"];

/**
 * Reopens a run whose background work gave up, for a dead-letter retry: queued again from its last
 * checkpoint. Only a top-level run failed by its work, and only while no newer background run was
 * started from its chat (two runs would answer one chat). A sub-run is not reopened: its parent has
 * already gone on without it. Returns whether it reopened.
 */
export async function reopenFailedRun(tx: Tx, runId: string): Promise<boolean> {
  const rows = await tx`
    update agent_runs r set status = 'queued', error_code = null, resume_at = null,
      version = version + 1, updated_at = now()
    where r.id = ${runId} and r.driver = 'workflow' and r.status = 'failed'
      and r.error_code = any(${WORK_FAILURE_CODES}::text[]) and r.parent_run_id is null
      and not exists (
        select 1 from agent_runs newer
        where newer.conversation_id = r.conversation_id and newer.driver = 'workflow'
          and (newer.created_at, newer.id) > (r.created_at, r.id))
    returning r.id`;
  return rows.length === 1;
}

/** The chat a streamed reply's run answered, or undefined for any other run (CHAT-6 follow-ups). */
export async function streamRunConversation(tx: Tx, runId: string): Promise<string | undefined> {
  const [row] = await tx<{ conversation_id: string }[]>`
    select conversation_id from agent_runs
    where id = ${runId} and driver = 'stream' and conversation_id is not null`;
  return row?.conversation_id;
}
