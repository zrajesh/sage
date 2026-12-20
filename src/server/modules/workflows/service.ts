/**
 * Workflows service (WF-1, WF-3, WF-5, WF-6; architecture 07 sections 4 and 5; ADR-040).
 * Responsibility: durable background work on Postgres. A change and the work it causes are written in
 * one transaction (`enqueueWorkflow`); the dispatcher (`dispatchDue`) claims due work with a lease,
 * runs its handler outside any transaction, and records the outcome. Retryable failures back off,
 * and a connected service's rate limit is not tried again before it resets (ADR-122); permanent ones and exhausted retries land in the dead-letter list, which the owner can retry.
 * Work that the queuing request runs itself (`runWorkflowNow`) is queued with a delay, so the
 * dispatcher only takes it over when that request stopped before finishing.
 * A handler can extend its lease while it works and end an attempt as a wait (`resumeAt`), which
 * queues the work again without counting the attempt (ADR-052). Work whose last worker stopped
 * without finishing is buried, and its kind's `onBuried` ends the subject in the same transaction.
 * Public: enqueueWorkflow, runWorkflowNow, dispatchDue, listDeadLetters, retryDeadLetter,
 * backoffSeconds.
 */
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors, rateLimitSecondsOf } from "@/server/platform/http/api-error";
import { log } from "@/server/platform/http/logger";
import * as repository from "./repository";
import {
  PermanentWorkflowError,
  type BuriedHandlers,
  type RetryHandlers,
  type WorkflowHandler,
  type WorkflowHandlers,
  type WorkflowKind,
  type WorkflowStatus,
} from "./types";

export { PermanentWorkflowError } from "./types";
export type {
  BuriedHandlers,
  RetryHandler,
  RetryHandlers,
  WorkflowHandler,
  WorkflowHandlers,
  WorkflowJob,
  WorkflowKind,
} from "./types";

const DEFAULT_MAX_ATTEMPTS = 5;
const BASE_DELAY_SECONDS = 30;
const MAX_DELAY_SECONDS = 3600;
const DEAD_LETTER_LIMIT = 100;
const DEFAULT_LEASE_SECONDS = 300;
const ERROR_CODE = /^[a-z_]{1,60}$/;

/** Queues work in the caller's transaction. Repeating it for the same subject adds nothing. */
export async function enqueueWorkflow(
  tx: Tx,
  work: {
    userId: string;
    kind: WorkflowKind;
    subjectId: string;
    input: Record<string, string>;
    maxAttempts?: number;
    /** Set when the caller runs the work itself with `runWorkflowNow`; the dispatcher waits this long. */
    delaySeconds?: number;
  },
): Promise<boolean> {
  const { maxAttempts = DEFAULT_MAX_ATTEMPTS, delaySeconds = 0, ...record } = work;
  return await repository.insertRecord(tx, { ...record, maxAttempts, delaySeconds });
}

/**
 * Wakes work that is waiting (a background run paused for an approval) so the dispatcher takes it
 * at once. Returns whether any was waiting.
 */
export async function wakeWorkflow(
  tx: Tx,
  work: { kind: WorkflowKind; subjectId: string },
): Promise<boolean> {
  return await repository.wakeRecord(tx, work);
}

/** Delay before attempt `attempt + 1`: 30 s doubling, at most an hour. */
export function backoffSeconds(attempt: number): number {
  return Math.min(BASE_DELAY_SECONDS * 2 ** Math.max(attempt - 1, 0), MAX_DELAY_SECONDS);
}

/** A stable code for logs and the record; messages are never stored (they can hold personal data). */
function errorCode(error: unknown): string {
  if (error instanceof PermanentWorkflowError && ERROR_CODE.test(error.code)) {
    return error.code;
  }
  return error instanceof PermanentWorkflowError ? "permanent_failure" : "handler_failed";
}

function outcomeOf(
  error: unknown,
  claimed: { attempts: number; max_attempts: number },
): repository.Outcome {
  const { attempts, max_attempts } = claimed;
  const code = errorCode(error);
  if (error instanceof PermanentWorkflowError) {
    return { status: "dead", errorCode: code, delaySeconds: 0 };
  }
  if (attempts >= max_attempts) {
    return { status: "dead", errorCode: "retries_exhausted", delaySeconds: 0 };
  }
  const limitSeconds = rateLimitSecondsOf(error);
  if (limitSeconds !== undefined) {
    // The attempt still counts, so a limit that never lifts ends in the dead-letter list.
    const delaySeconds = Math.max(backoffSeconds(attempts), limitSeconds);
    return { status: "queued", errorCode: "rate_limited", delaySeconds };
  }
  return { status: "queued", errorCode: code, delaySeconds: backoffSeconds(attempts) };
}

export type RunResult = "succeeded" | "retrying" | "waiting" | "dead" | "skipped";

function waitOutcome(at: Date | undefined): repository.Outcome {
  if (at === undefined) {
    return { status: "succeeded", errorCode: null, delaySeconds: 0 };
  }
  const delaySeconds = Math.max(0, Math.ceil((at.getTime() - Date.now()) / 1000));
  return { status: "queued", errorCode: null, delaySeconds, isWait: true };
}

/** Runs a claimed attempt outside any transaction and records its outcome, fenced by the attempt. */
async function runClaimed(
  db: Db,
  job: {
    id: string;
    userId: string;
    claimed: repository.ClaimedRow;
    handler: WorkflowHandler;
    leaseSeconds: number;
  },
): Promise<RunResult> {
  const { id, userId, claimed, handler, leaseSeconds } = job;
  const { kind, input, attempts, max_attempts: maxAttempts } = claimed;
  const claimRef = { id, attempt: attempts };
  let waitUntil: Date | undefined;
  let outcome: repository.Outcome;
  try {
    await handler({
      userId,
      input,
      renewLease: () =>
        withOwner(db, userId, (tx) => repository.renewLease(tx, claimRef, leaseSeconds)),
      resumeAt: (at) => {
        waitUntil = at;
      },
      isLastAttempt: attempts >= maxAttempts,
    });
    outcome = waitOutcome(waitUntil);
  } catch (error: unknown) {
    outcome = outcomeOf(error, claimed);
    log("warn", "workflow.attempt_failed", {
      workflowId: id,
      kind,
      attempts,
      code: errorCode(error),
    });
  }
  const isRecorded = await withOwner(db, userId, (tx) => repository.finish(tx, claimRef, outcome));
  if (!isRecorded) {
    // Another worker took the lease after ours lapsed; its result stands.
    return "skipped";
  }
  const { status, isWait = false } = outcome;
  if (isWait) {
    return "waiting";
  }
  return status === "queued" ? "retrying" : status;
}

async function runOne(
  db: Db,
  due: repository.DueRow,
  options: { handlers: WorkflowHandlers; leaseSeconds: number; onBuried?: BuriedHandlers },
): Promise<RunResult> {
  const { id, user_id: userId } = due;
  const { handlers, leaseSeconds, onBuried = {} } = options;
  const claimed = await withOwner(db, userId, (tx) => repository.claim(tx, id, leaseSeconds));
  if (claimed === null) {
    const isBuried = await withOwner(db, userId, async (tx) => {
      const buried = await repository.buryLapsed(tx, id);
      if (buried === null) {
        return false;
      }
      const { kind, input } = buried;
      await onBuried[kind]?.(tx, { userId, input });
      return true;
    });
    if (isBuried) {
      log("warn", "workflow.lease_expired", { workflowId: id });
    }
    return isBuried ? "dead" : "skipped";
  }
  const handler = handlers[claimed.kind];
  return await runClaimed(db, { id, userId, claimed, handler, leaseSeconds });
}

/**
 * Runs queued work at once in this request, with the caller's handler, under the same lease and
 * outcome rules as the dispatcher. "skipped" when it is not queued (already taken or finished).
 */
export async function runWorkflowNow(
  db: Db,
  work: { userId: string; kind: WorkflowKind; subjectId: string; handler: WorkflowHandler },
): Promise<RunResult> {
  const { userId, kind, subjectId, handler } = work;
  const claimed = await withOwner(db, userId, (tx) =>
    repository.claimSubject(tx, { kind, subjectId }, DEFAULT_LEASE_SECONDS),
  );
  if (claimed === null) {
    return "skipped";
  }
  const { id } = claimed;
  return await runClaimed(db, {
    id,
    userId,
    claimed,
    handler,
    leaseSeconds: DEFAULT_LEASE_SECONDS,
  });
}

export type DispatchSummary = Record<RunResult, number>;
export type DispatchLane = repository.Lane;

const ALL_KINDS: repository.Lane = { kinds: [], isExcept: true };

/**
 * Runs every piece of work that is due, a batch at a time, until none is left or `maxBatches` is
 * reached. Safe to call from several processes at once.
 */
export async function dispatchDue(
  db: Db,
  options: {
    handlers: WorkflowHandlers;
    /** Ends the subject of work whose last worker stopped without finishing. */
    onBuried?: BuriedHandlers;
    /** The kinds this call takes (a lane); all kinds when left out. */
    lane?: repository.Lane;
    batchSize?: number;
    maxBatches?: number;
    leaseSeconds?: number;
  },
): Promise<DispatchSummary> {
  const { handlers, onBuried = {}, batchSize = 10, maxBatches = 10, lane = ALL_KINDS } = options;
  const { leaseSeconds = DEFAULT_LEASE_SECONDS } = options;
  const summary: DispatchSummary = { succeeded: 0, retrying: 0, waiting: 0, dead: 0, skipped: 0 };
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const due = await repository.listDue(db, { limit: batchSize, lane });
    for (const row of due) {
      summary[await runOne(db, row, { handlers, leaseSeconds, onBuried })] += 1;
    }
    if (due.length < batchSize) {
      break;
    }
  }
  return summary;
}

export type DeadLetter = {
  id: string;
  kind: WorkflowKind;
  status: WorkflowStatus;
  attempts: number;
  errorCode: string | null;
  createdAt: string;
  failedAt: string;
};

/** The owner's dead-letter list (architecture 07 section 4: "Retries exhausted"). */
export async function listDeadLetters(tx: Tx): Promise<DeadLetter[]> {
  const rows = await repository.listDead(tx, DEAD_LETTER_LIMIT);
  return rows.map(({ id, kind, status, attempts, last_error_code, created_at, updated_at }) => ({
    id,
    kind,
    status,
    attempts,
    errorCode: last_error_code,
    createdAt: created_at.toISOString(),
    failedAt: updated_at.toISOString(),
  }));
}

/**
 * Queues a dead-letter item again with fresh attempts, and reopens its subject when its kind ended
 * it (`onRetry`), in the caller's transaction. Not found unless it is the owner's and dead; a
 * conflict when the subject cannot continue, so the caller's transaction leaves the item as it was.
 */
export async function retryDeadLetter(
  tx: Tx,
  item: { id: string; onRetry?: RetryHandlers },
): Promise<void> {
  const { id, onRetry = {} } = item;
  const requeued = await repository.requeueDead(tx, id);
  if (requeued === null) {
    throw errors.notFound();
  }
  const { user_id: userId, kind, input } = requeued;
  const reopen = onRetry[kind];
  if (reopen !== undefined && !(await reopen(tx, { userId, input }))) {
    throw errors.conflict("not_retryable", "This work has ended another way and cannot run again.");
  }
}
