/** Workflow kinds, statuses and the handler contract shared by the module and its definitions. */
import type { Tx } from "@/server/platform/db/tx";
import type { WORKFLOW_KINDS, WORKFLOW_STATUSES } from "@/server/platform/db/schema/workflows";

export type WorkflowKind = (typeof WORKFLOW_KINDS)[number];
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

/** What a handler is given for one attempt. */
export type WorkflowJob = {
  userId: string;
  input: unknown;
  /**
   * Extends this attempt's lease. False when the lease was lost (it lapsed and another worker took
   * the work): the handler must stop without writing anything more.
   */
  renewLease: () => Promise<boolean>;
  /**
   * Ends the attempt as a wait: the work is queued again for `at` and the attempt is not counted
   * (waiting for quota is not a failure, ADR-052). Takes effect when the handler returns normally.
   */
  resumeAt: (at: Date) => void;
  /** True on the last attempt: if this one throws, the work goes to the dead-letter list. */
  isLastAttempt?: boolean;
};

/** Runs one attempt of a piece of work. Throwing retries it unless the error is permanent. */
export type WorkflowHandler = (job: WorkflowJob) => Promise<void>;

export type WorkflowHandlers = Record<WorkflowKind, WorkflowHandler>;

/**
 * Called in the same transaction that sends work to the dead-letter list because its last worker
 * stopped without finishing (no handler ran to see it was the last attempt), so the work's subject
 * does not stay unfinished for ever.
 */
export type BuriedHandler = (tx: Tx, job: { userId: string; input: unknown }) => Promise<void>;

export type BuriedHandlers = Partial<Record<WorkflowKind, BuriedHandler>>;

/**
 * Called in the transaction that retries a dead-letter item, for work whose subject was ended when
 * the work gave up: reopens the subject so the retried work continues it. Returns false when the
 * subject cannot continue (it ended another way, or newer work took its place); the retry is then
 * refused and the item stays in the list.
 */
export type RetryHandler = (tx: Tx, job: { userId: string; input: unknown }) => Promise<boolean>;

export type RetryHandlers = Partial<Record<WorkflowKind, RetryHandler>>;

/** Thrown by a handler when trying again cannot help (bad input, the subject is gone for good). */
export class PermanentWorkflowError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = "PermanentWorkflowError";
    this.code = code;
  }
}
