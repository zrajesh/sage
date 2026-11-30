/** Workflow kinds, statuses and the handler contract shared by the module and its definitions. */
import type { WORKFLOW_KINDS, WORKFLOW_STATUSES } from "@/server/platform/db/schema/workflows";

export type WorkflowKind = (typeof WORKFLOW_KINDS)[number];
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

/** Runs one attempt of a piece of work. Throwing retries it unless the error is permanent. */
export type WorkflowHandler = (job: { userId: string; input: unknown }) => Promise<void>;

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
