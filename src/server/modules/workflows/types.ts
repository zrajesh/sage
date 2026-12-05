/** Workflow kinds, statuses and the handler contract shared by the module and its definitions. */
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

/** Thrown by a handler when trying again cannot help (bad input, the subject is gone for good). */
export class PermanentWorkflowError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = "PermanentWorkflowError";
    this.code = code;
  }
}
