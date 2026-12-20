/**
 * Background work dispatcher (architecture 07 section 5, ADR-040). Responsibility: name the handler
 * for each workflow kind and run due work in this process. `kickDispatcher` is called after a
 * transaction that queued work commits; it never throws and never delays the caller. Work that a
 * stopped process left behind is picked up by the next kick once its lease lapses. Signed-in page
 * loads nudge the dispatcher too (`nudgeDispatcher`, at most once a minute per process), so retries,
 * lapsed leases and taken-over work run without waiting for new work (architecture 07 section 2).
 * The daily reconciler also runs on a nudge at most once an hour per process, so automation runs are
 * planned even when the platform cron is missed (ADR-043). Agent runs have a lane of their own
 * (ADR-055), shared with research and shopping runs and evaluations, so a long run never delays other work.
 * Public: WORKFLOW_HANDLERS, WORKFLOW_BURIED_HANDLERS, WORKFLOW_RETRY_HANDLERS, kickDispatcher, nudgeDispatcher,
 * reconcileAndDispatch.
 */
import { readMailArrivals } from "@/server/modules/automations/mail-reader";
import { readMeetingStarts } from "@/server/modules/automations/meeting-reader";
import { reconcileAll } from "@/server/modules/automations/reconcile";
import { pruneWebhookEventsForOwners } from "@/server/modules/github/webhooks";
import { queueStaleReindexForOwners } from "@/server/modules/knowledge/service";
import { expireDueForOwners } from "@/server/modules/memory/service";
import { planScans } from "@/server/modules/suggestions/service";
import {
  dispatchDue,
  type BuriedHandlers,
  type DispatchLane,
  type RetryHandlers,
  type WorkflowHandlers,
} from "@/server/modules/workflows/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { createProviders } from "@/server/platform/providers";
import { log } from "@/server/platform/http/logger";
import { pruneEvalRuns } from "@/server/platform/llm/eval-store";
import { pruneOperationalData } from "@/server/platform/db/retention";
import { agentRunBuried, runAgentWork } from "./agent-run";
import { runAutomation } from "./automation-run";
import { runBriefingWork } from "./briefing";
import { summarizeChat } from "./conversation-summary";
import { evaluationRunBuried, runEvaluationWork } from "./evaluation-run";
import { handedOffBuried } from "./handed-off";
import { runPriceCheckWork } from "./price-check";
import { indexDocumentVersion } from "./document-indexing";
import { runDailyBackup } from "./daily-backup";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { resealCredentials } from "./reseal-credentials";
import { extractMemories } from "./memory-extraction";
import { deliverNotificationWork } from "./notification-delivery";
import { researchRunBuried, runResearchWork } from "./research-run";
import { agentRunRetried, researchRunRetried, shoppingRunRetried } from "./retried";
import { runShoppingWork, shoppingRunBuried } from "./shopping-run";
import { runSuggestionScan } from "./suggestion-scan";

export const WORKFLOW_HANDLERS: WorkflowHandlers = {
  memory_extraction: extractMemories,
  document_indexing: indexDocumentVersion,
  automation_run: runAutomation,
  notification_delivery: deliverNotificationWork,
  agent_run: runAgentWork,
  research_run: runResearchWork,
  briefing: runBriefingWork,
  shopping_run: runShoppingWork,
  price_check: runPriceCheckWork,
  suggestion_scan: runSuggestionScan,
  evaluation_run: runEvaluationWork,
  conversation_summary: summarizeChat,
};

/** Kinds whose subject must be ended when its work is buried after a stopped last attempt. */
export const WORKFLOW_BURIED_HANDLERS: BuriedHandlers = {
  agent_run: agentRunBuried,
  research_run: researchRunBuried,
  shopping_run: shoppingRunBuried,
  briefing: handedOffBuried,
  price_check: handedOffBuried,
  evaluation_run: evaluationRunBuried,
};

/**
 * Kinds whose failed subject a dead-letter retry must reopen; without it the retried work would find
 * its run ended and do nothing. Other kinds start their work again from their input.
 */
export const WORKFLOW_RETRY_HANDLERS: RetryHandlers = {
  agent_run: agentRunRetried,
  research_run: researchRunRetried,
  shopping_run: shoppingRunRetried,
};

const NUDGE_INTERVAL_MS = 60_000;
const RECONCILE_INTERVAL_MS = 3_600_000;

let lastNudgeAt = Number.NEGATIVE_INFINITY;
let lastReconcileAt = Number.NEGATIVE_INFINITY;

/**
 * A lane of the dispatcher: drains due work of its kinds in this process, one pass at a time; a
 * kick during a pass makes it look again. Returns the lane's kick.
 */
function createLane(lane: DispatchLane): () => void {
  let isDispatching = false;
  let kicks = 0;
  const drain = async (): Promise<void> => {
    isDispatching = true;
    try {
      let seen: number;
      do {
        seen = kicks;
        await dispatchDue(getDb(), {
          handlers: WORKFLOW_HANDLERS,
          onBuried: WORKFLOW_BURIED_HANDLERS,
          lane,
        });
      } while (kicks !== seen);
    } finally {
      isDispatching = false;
    }
  };
  return () => {
    kicks += 1;
    if (isDispatching) {
      return;
    }
    void drain().catch((error: unknown) => {
      log("error", "workflow.dispatch_failed", {
        causeName: error instanceof Error ? error.name : typeof error,
      });
    });
  };
}

/**
 * Agent run slices can take minutes, so they run in a lane of their own, drained independently: a
 * long run never holds up memory extraction, indexing, automations or notifications behind it.
 */
const LONG_KINDS: DispatchLane["kinds"] = [
  "agent_run",
  "research_run",
  "shopping_run",
  "evaluation_run",
];

const LANE_KICKS = [
  createLane({ kinds: LONG_KINDS, isExcept: false }),
  createLane({ kinds: LONG_KINDS, isExcept: true }),
];

/** Starts dispatching due work in the background, in every lane. Never throws or waits. */
export function kickDispatcher(): void {
  for (const kick of LANE_KICKS) {
    kick();
  }
}

/** Plans automation runs and today's suggestion scans, then runs due work. Used by the daily cron and by nudges. */
export async function reconcileAndDispatch(): Promise<{ owners: number; planned: number }> {
  const summary = await reconcileAll(getDb(), {
    readMeetings: readMeetingStarts,
    readMail: readMailArrivals,
  });
  // Today's suggestion scans (ADR-083); a failure here never stops automation planning.
  await planScans(getDb()).catch((error: unknown) => {
    log("error", "suggestions.plan_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
  });
  // Memories past their last valid day stop being in use (MEM-6); a failure never stops planning.
  await expireDueForOwners(getDb()).catch((error: unknown) => {
    log("error", "memory.expire_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
  });
  // Documents indexed with an older embedding model are re-indexed in the background (KB-8).
  await queueStaleReindexForOwners(getDb()).catch((error: unknown) => {
    log("error", "knowledge.reindex_queue_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
  });
  // Webhook events are kept 7 days (architecture 03); a failure never stops planning.
  await pruneWebhookEventsForOwners(getDb(), new Date()).catch((error: unknown) => {
    log("error", "github.webhook_prune_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
  });
  // Evaluation runs are kept 30 days, except each route's latest measurement (ADR-133).
  await pruneEvalRuns(getDb(), new Date()).catch((error: unknown) => {
    log("error", "evaluation.prune_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
  });
  // Rate-limit windows, expired keys, old finished work and step payloads (architecture 03 section 5).
  await pruneOperationalData(getDb(), new Date()).catch((error: unknown) => {
    log("error", "retention.prune_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
  });
  // Today's encrypted backup (architecture 07 section 7); a failure notifies and never stops planning.
  await runDailyBackup({
    db: getDb(),
    files: createProviders(getConfig()).files,
    key: getConfig().backupKey,
    now: new Date(),
  }).catch((error: unknown) => {
    log("error", "backup.run_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
  });
  // After an ENCRYPTION_KEY rotation, older sealed credentials move to the new key (ADR-153).
  await resealCredentials({ db: getDb(), keyring: createKeyring(getConfig().encryption) })
    .then(({ resealed, unreadable }) => {
      if (resealed + unreadable > 0) log("info", "credentials.resealed", { resealed, unreadable });
    })
    .catch((error: unknown) => {
      log("error", "credentials.reseal_failed", {
        causeName: error instanceof Error ? error.name : typeof error,
      });
    });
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
