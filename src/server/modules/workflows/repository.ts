/**
 * Workflow records repository (ADR-040). Responsibility: the SQL for enqueueing, claiming, finishing
 * and retrying background work. Every write runs inside the owner's transaction; only `listDue` reads
 * across owners, through the read-only dispatcher policy. Times come from the database clock, so
 * concurrent dispatchers agree on what is due.
 */
import type { Db, Tx } from "@/server/platform/db/tx";
import { uuidv7 } from "@/server/platform/db/ids";
import type { WorkflowKind, WorkflowStatus } from "./types";

export type NewRecord = {
  userId: string;
  kind: WorkflowKind;
  subjectId: string;
  input: Record<string, string>;
  maxAttempts: number;
  /** Seconds before the dispatcher may take it; the caller runs it itself first (`claimSubject`). */
  delaySeconds: number;
};

/** Inserts the record unless one exists for the same kind and subject. Returns whether it was new. */
export async function insertRecord(tx: Tx, record: NewRecord): Promise<boolean> {
  const { userId, kind, subjectId, input, maxAttempts, delaySeconds } = record;
  const rows = await tx`
    insert into workflow_records (id, user_id, kind, subject_id, input, max_attempts, next_attempt_at)
    values (${uuidv7()}, ${userId}, ${kind}, ${subjectId}, ${tx.json(input)}, ${maxAttempts},
            now() + make_interval(secs => ${delaySeconds}))
    on conflict (user_id, kind, subject_id) do nothing
    returning id`;
  return rows.length === 1;
}

export type DueRow = { id: string; user_id: string };

/** Which kinds a dispatcher lane takes: only these, or all but these. */
export type Lane = { kinds: readonly WorkflowKind[]; isExcept: boolean };

/** Ids and owners of work that is due in the lane, oldest first. Runs in a dispatcher transaction. */
export async function listDue(db: Db, query: { limit: number; lane: Lane }): Promise<DueRow[]> {
  const { limit, lane } = query;
  const { kinds, isExcept } = lane;
  const names: string[] = [...kinds];
  return await db.begin(async (tx) => {
    await tx`select set_config('app.dispatcher', 'on', true)`;
    return await tx<DueRow[]>`
      select id, user_id from workflow_records
      where ((status = 'queued' and next_attempt_at <= now())
          or (status = 'running' and lease_until < now()))
        and (kind = any(${names}::text[])) <> ${isExcept}
      order by next_attempt_at
      limit ${limit}`;
  });
}

export type ClaimedRow = {
  kind: WorkflowKind;
  input: unknown;
  attempts: number;
  max_attempts: number;
};

/**
 * Takes the lease on a due record and counts the attempt. The condition is checked again under the
 * row lock, so two dispatchers never both win. A lapsed lease whose attempts are used up is not
 * claimed; `buryLapsed` ends it instead.
 */
export async function claim(tx: Tx, id: string, leaseSeconds: number): Promise<ClaimedRow | null> {
  const rows = await tx<ClaimedRow[]>`
    update workflow_records
    set status = 'running', attempts = attempts + 1, is_wake_requested = false,
        lease_until = now() + make_interval(secs => ${leaseSeconds}), updated_at = now()
    where id = ${id} and attempts < max_attempts
      and ((status = 'queued' and next_attempt_at <= now())
        or (status = 'running' and lease_until < now()))
    returning kind, input, attempts, max_attempts`;
  return rows[0] ?? null;
}

/**
 * Takes the lease on a queued record by its subject before it is due: the request that queued the
 * work runs it at once, and the dispatcher only gets it if that never happened.
 */
export async function claimSubject(
  tx: Tx,
  subject: { kind: WorkflowKind; subjectId: string },
  leaseSeconds: number,
): Promise<(ClaimedRow & { id: string }) | null> {
  const { kind, subjectId } = subject;
  const rows = await tx<(ClaimedRow & { id: string })[]>`
    update workflow_records
    set status = 'running', attempts = attempts + 1, is_wake_requested = false,
        lease_until = now() + make_interval(secs => ${leaseSeconds}), updated_at = now()
    where kind = ${kind} and subject_id = ${subjectId}
      and status = 'queued' and attempts < max_attempts
    returning id, kind, input, attempts, max_attempts`;
  return rows[0] ?? null;
}

/**
 * Ends a record whose worker stopped (lease lapsed) after its last allowed attempt. Returns what it
 * was, so its subject can be ended too, or null when it was not lapsed.
 */
export async function buryLapsed(
  tx: Tx,
  id: string,
): Promise<{ kind: WorkflowKind; input: unknown } | null> {
  const rows = await tx<{ kind: WorkflowKind; input: unknown }[]>`
    update workflow_records
    set status = 'dead', lease_until = null, last_error_code = 'lease_expired',
        finished_at = now(), updated_at = now()
    where id = ${id} and status = 'running' and lease_until < now() and attempts >= max_attempts
    returning kind, input`;
  return rows[0] ?? null;
}

/** How an attempt ended: done, dead (no more tries), or queued again after a delay. */
export type Outcome = {
  status: "succeeded" | "dead" | "queued";
  errorCode: string | null;
  delaySeconds: number;
  /** A wait, not a failure: the attempt is given back. */
  isWait?: boolean;
};

/**
 * Records how an attempt ended. Fenced by the attempt number: a worker whose lease lapsed and was
 * claimed again cannot overwrite the newer attempt's result. A wait on work that was woken during
 * the attempt is due at once (ADR-055). Returns whether the write applied.
 */
export async function finish(
  tx: Tx,
  claimRef: { id: string; attempt: number },
  outcome: Outcome,
): Promise<boolean> {
  const { id, attempt } = claimRef;
  const { status, errorCode, delaySeconds, isWait = false } = outcome;
  const isFinal = status !== "queued";
  const refund = isWait ? 1 : 0;
  // A wait cut short: the work was woken while this attempt ran, so it is due again at once.
  const rows = await tx`
    update workflow_records
    set status = ${status}, lease_until = null, last_error_code = ${errorCode},
        attempts = attempts - ${refund},
        next_attempt_at = case when ${isWait} and is_wake_requested then now()
          else now() + make_interval(secs => ${delaySeconds}) end,
        is_wake_requested = false,
        finished_at = ${isFinal ? tx`now()` : null}, updated_at = now()
    where id = ${id} and status = 'running' and attempts = ${attempt}
    returning id`;
  return rows.length === 1;
}

/** Extends a running attempt's lease, fenced by the attempt. Returns whether it still held it. */
export async function renewLease(
  tx: Tx,
  claimRef: { id: string; attempt: number },
  leaseSeconds: number,
): Promise<boolean> {
  const { id, attempt } = claimRef;
  const rows = await tx`
    update workflow_records
    set lease_until = now() + make_interval(secs => ${leaseSeconds}), updated_at = now()
    where id = ${id} and status = 'running' and attempts = ${attempt}
    returning id`;
  return rows.length === 1;
}

/** Puts a dead record back in the queue with fresh attempts. Returns what it was, or null when not dead. */
export async function requeueDead(
  tx: Tx,
  id: string,
): Promise<{ user_id: string; kind: WorkflowKind; input: unknown } | null> {
  const rows = await tx<{ user_id: string; kind: WorkflowKind; input: unknown }[]>`
    update workflow_records
    set status = 'queued', attempts = 0, next_attempt_at = now(), finished_at = null,
        last_error_code = null, updated_at = now()
    where id = ${id} and status = 'dead'
    returning user_id, kind, input`;
  return rows[0] ?? null;
}

export type RecordRow = {
  id: string;
  kind: WorkflowKind;
  status: WorkflowStatus;
  attempts: number;
  max_attempts: number;
  last_error_code: string | null;
  created_at: Date;
  updated_at: Date;
};

/** The owner's dead-letter list, newest first. */
export async function listDead(tx: Tx, limit: number): Promise<RecordRow[]> {
  return await tx<RecordRow[]>`
    select id, kind, status, attempts, max_attempts, last_error_code, created_at, updated_at
    from workflow_records
    where status = 'dead'
    order by updated_at desc, id desc
    limit ${limit}`;
}

/**
 * Makes waiting work of this kind for this subject due now. Work whose attempt is still running is
 * marked instead, so that attempt does not end in a long wait that misses the wake (ADR-055).
 * Returns whether any was waiting or running.
 */
export async function wakeRecord(
  tx: Tx,
  input: { kind: WorkflowKind; subjectId: string },
): Promise<boolean> {
  const { kind, subjectId } = input;
  const rows = await tx`
    update workflow_records
    set next_attempt_at = case when status = 'queued' then now() else next_attempt_at end,
        is_wake_requested = (status = 'running'), updated_at = now()
    where kind = ${kind} and subject_id = ${subjectId}
      and ((status = 'queued' and next_attempt_at > now()) or status = 'running')
    returning id`;
  return rows.length > 0;
}
