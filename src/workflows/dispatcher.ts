/**
 * Background work dispatcher (architecture 07 section 5, ADR-040). Responsibility: name the handler
 * for each workflow kind and run due work in this process. `kickDispatcher` is called after a
 * transaction that queued work commits; it never throws and never delays the caller. Work that a
 * stopped process left behind is picked up by the next kick once its lease lapses. Signed-in page
 * loads nudge the dispatcher too (`nudgeDispatcher`, at most once a minute per process), so retries,
 * lapsed leases and taken-over work run without waiting for new work (architecture 07 section 2).
 * Public: WORKFLOW_HANDLERS, kickDispatcher, nudgeDispatcher.
 */
import { dispatchDue, type WorkflowHandlers } from "@/server/modules/workflows/service";
import { getDb } from "@/server/platform/db/client";
import { log } from "@/server/platform/http/logger";
import { indexDocumentVersion } from "./document-indexing";
import { extractMemories } from "./memory-extraction";

export const WORKFLOW_HANDLERS: WorkflowHandlers = {
  memory_extraction: extractMemories,
  document_indexing: indexDocumentVersion,
};

const NUDGE_INTERVAL_MS = 60_000;

let isDispatching = false;
let kicks = 0;
let lastNudgeAt = Number.NEGATIVE_INFINITY;

async function drain(): Promise<void> {
  isDispatching = true;
  try {
    let seen: number;
    do {
      seen = kicks;
      await dispatchDue(getDb(), { handlers: WORKFLOW_HANDLERS });
    } while (kicks !== seen);
  } finally {
    isDispatching = false;
  }
}

/** Starts dispatching due work in the background; a kick during a run makes it look again. */
export function kickDispatcher(): void {
  kicks += 1;
  if (isDispatching) {
    return;
  }
  void drain().catch((error: unknown) => {
    log("error", "workflow.dispatch_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
  });
}

/** Kicks the dispatcher unless this process did so less than a minute ago. Returns whether it did. */
export function nudgeDispatcher(now: number = Date.now()): boolean {
  if (now - lastNudgeAt < NUDGE_INTERVAL_MS) {
    return false;
  }
  lastNudgeAt = now;
  kickDispatcher();
  return true;
}
