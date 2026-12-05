/**
 * Background work dispatcher (architecture 07 section 5, ADR-040). Responsibility: name the handler
 * for each workflow kind and run due work in this process. `kickDispatcher` is called after a
 * transaction that queued work commits; it never throws and never delays the caller. Work that a
 * stopped process left behind is picked up by the next kick once its lease lapses. Signed-in page
 * loads nudge the dispatcher too (`nudgeDispatcher`, at most once a minute per process), so retries,
 * lapsed leases and taken-over work run without waiting for new work (architecture 07 section 2).
 * The daily reconciler also runs on a nudge at most once an hour per process, so automation runs are
 * planned even when the platform cron is missed (ADR-043).
 * Public: WORKFLOW_HANDLERS, kickDispatcher, nudgeDispatcher, reconcileAndDispatch.
 */
import { reconcileAll } from "@/server/modules/automations/service";
import { dispatchDue, type WorkflowHandlers } from "@/server/modules/workflows/service";
import { getDb } from "@/server/platform/db/client";
import { log } from "@/server/platform/http/logger";
import { runAgentWork } from "./agent-run";
import { runAutomation } from "./automation-run";
import { indexDocumentVersion } from "./document-indexing";
import { extractMemories } from "./memory-extraction";
import { deliverNotificationWork } from "./notification-delivery";

export const WORKFLOW_HANDLERS: WorkflowHandlers = {
  memory_extraction: extractMemories,
  document_indexing: indexDocumentVersion,
  automation_run: runAutomation,
  notification_delivery: deliverNotificationWork,
  agent_run: runAgentWork,
};

const NUDGE_INTERVAL_MS = 60_000;
const RECONCILE_INTERVAL_MS = 3_600_000;

let isDispatching = false;
let kicks = 0;
let lastNudgeAt = Number.NEGATIVE_INFINITY;
let lastReconcileAt = Number.NEGATIVE_INFINITY;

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

/** Plans automation runs, then runs due work. Used by the daily cron and by nudges. */
export async function reconcileAndDispatch(): Promise<{ owners: number; planned: number }> {
  const summary = await reconcileAll(getDb());
  kickDispatcher();
  return summary;
}

function reconcileInBackground(now: number): void {
  if (now - lastReconcileAt < RECONCILE_INTERVAL_MS) {
    kickDispatcher();
    return;
  }
  lastReconcileAt = now;
  void reconcileAndDispatch().catch((error: unknown) => {
    log("error", "automation.reconcile_failed", {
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
  reconcileInBackground(now);
  return true;
}
