/**
 * Background work dispatcher (architecture 07 section 5, ADR-040). Responsibility: name the handler
 * for each workflow kind and run due work in this process. `kickDispatcher` is called after a
 * transaction that queued work commits; it never throws and never delays the caller. Work that a
 * stopped process left behind is picked up by the next kick once its lease lapses.
 * Public: WORKFLOW_HANDLERS, kickDispatcher.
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

let isDispatching = false;
let kicks = 0;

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
