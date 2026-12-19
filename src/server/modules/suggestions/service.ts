/**
 * Suggestions (PRO-1 to PRO-5; ADR-083, ADR-084). Responsibility: plan one scan per owner and day,
 * run the detectors and keep one suggestion per subject: new facts open it, the same facts keep a
 * dismissal, and an open one that is no longer found is resolved. Under the low-risk autonomy level
 * the scan accepts a few low-risk suggestions itself. Lists suggestions ranked, and records the
 * owner's accept, dismiss, mute and unmute. Public: planScans, runScan, listOpenSuggestions,
 * listSuggestions, decideSuggestion, validSuggestionId, getAutonomy, setAutonomy, scanDepsFor,
 * type ScanDeps.
 */
import { createHash } from "node:crypto";
import * as z from "zod/mini";
import {
  SUGGESTION_ACTION_LABELS,
  suggestionSchema,
  type Suggestion,
  type SuggestionDecision,
  type SuggestionDecisionResult,
  suggestionDecisionResultSchema,
} from "@/contracts/suggestions";
import { ownerToday } from "@/server/modules/access/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import type { Db, Tx } from "@/server/platform/db/tx";
import { listOwnerIds } from "@/server/platform/db/owners";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { log } from "@/server/platform/http/logger";
import { parseOutput } from "@/server/platform/http/output";
import { actOn, isLowRisk } from "./actions";
import { getAutonomy } from "./autonomy";
import type { Finding } from "./detectors";
import { rankSuggestions } from "./ranking";
import * as repository from "./repository";
import { gatherFindings, type ScanDeps } from "./scan";

export type { ScanDeps } from "./scan";
export { scanDepsFor } from "./deps";
export { getAutonomy, setAutonomy } from "./autonomy";

const LIST_LIMIT = 20;
/** Most suggestions Sage accepts by itself in one scan, so a backlog never floods the task list. */
const AUTO_ACT_LIMIT = 3;

/** A suggestion id from a URL; anything that is not a UUID is simply not found. */
export function validSuggestionId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw errors.notFound();
  return id;
}

/**
 * Queues today's scan for every owner that has none yet. One owner that fails is logged and
 * skipped, so the others still get their scan. Returns how many were queued.
 */
export async function planScans(db: Db): Promise<number> {
  const owners = await listOwnerIds(db);
  let planned = 0;
  for (const userId of owners) {
    const isQueued = await withOwner(db, userId, async (tx) => {
      const { id, isNew } = await repository.insertScan(tx, {
        userId,
        scanDate: await ownerToday(tx),
      });
      if (isNew) {
        await enqueueWorkflow(tx, {
          ...{ userId, kind: "suggestion_scan", subjectId: id },
          input: { scanId: id },
        });
      }
      return isNew;
    }).catch((error: unknown) => {
      log("warn", "suggestions.plan_failed", {
        userId,
        error: error instanceof Error ? error.name : "unknown",
      });
      return false;
    });
    planned += isQueued ? 1 : 0;
  }
  return planned;
}

/** The facts' fingerprint: the same facts give the same hash whatever their key order. */
function factsHash(facts: Finding["facts"]): string {
  const ordered = Object.keys(facts)
    .toSorted()
    .map((key) => [key, facts[key]]);
  return createHash("sha256").update(JSON.stringify(ordered)).digest("hex");
}

export type ScanSummary = { found: number; resolved: number; skipped: string[]; acted: number };

/**
 * Under "act on low-risk internal items", accepts the most urgent open low-risk suggestions, at most
 * a few per scan. Returns how many it accepted.
 */
async function actAutomatically(tx: Tx, input: { userId: string; at: Date }): Promise<number> {
  const { userId, at } = input;
  if ((await getAutonomy(tx)) !== "act_low_risk") return 0;
  const rows = await repository.lockOpen(tx, { limit: LIST_LIMIT });
  const chosen = rows.filter(({ kind }) => isLowRisk(kind)).slice(0, AUTO_ACT_LIMIT);
  let acted = 0;
  for (const row of chosen) {
    // A savepoint per action: a task deleted meanwhile skips that one, not the whole scan.
    const isDone = await tx
      .savepoint(async (sp) => {
        const taskId = await actOn(sp, { userId, row });
        await repository.recordDecision(sp, {
          ...{ id: row.id, status: "accepted", at },
          ...{ actedBy: "sage", taskId },
        });
        return true;
      })
      .catch(() => false);
    if (isDone) acted += 1;
  }
  return acted;
}

/**
 * Runs every detector and records what they found in one short transaction. A detector whose
 * source could not be read changes nothing of its kind. Finishes the scan row when given.
 */
export async function runScan(deps: ScanDeps, scanId?: string): Promise<ScanSummary> {
  const { db, userId, now } = deps;
  const results = await gatherFindings(deps);
  const at = now();
  return await withOwner(db, userId, async (tx) => {
    const summary: ScanSummary = { found: 0, resolved: 0, skipped: [], acted: 0 };
    for (const { kind, findings, complete } of results) {
      if (findings === undefined) {
        summary.skipped.push(kind);
        continue;
      }
      for (const finding of findings) {
        const { subjectKey, title, reason, evidence, weight, facts } = finding;
        await repository.upsertFinding(tx, {
          ...{ userId, kind, subjectKey, title, reason, evidence, weight, at },
          factsHash: factsHash(facts),
        });
      }
      summary.found += findings.length;
      // A read that reached its limit may have missed a subject, so nothing of its kind resolves.
      if (!complete) continue;
      const keep = findings.map(({ subjectKey }) => subjectKey);
      summary.resolved += await repository.resolveMissing(tx, { kind, keep, at });
    }
    // A retried attempt of a scan that already finished does not act again (at most 3 a scan).
    const isFirstFinish =
      scanId === undefined || (await repository.finishScan(tx, { id: scanId, at }));
    if (isFirstFinish) summary.acted = await actAutomatically(tx, { userId, at });
    return summary;
  });
}

function viewInput(row: repository.SuggestionRow): unknown {
  const { id, kind, title, reason, evidence, weight, status, detected_at } = row;
  const { acted_by: actedBy, task_id: taskId } = row;
  return {
    ...{ id, kind, title, reason, evidence, weight, status, taskId, actedBy },
    action: SUGGESTION_ACTION_LABELS[kind],
    detectedAt: detected_at.toISOString(),
  };
}

/** A row that no longer fits the contract is left out, so it cannot break the whole list. */
function listedView(row: repository.SuggestionRow): Suggestion[] {
  const { success, data } = suggestionSchema.safeParse(viewInput(row));
  return success ? [data] : [];
}

/** Open (or muted) suggestions, ranked: most urgent first, kinds mixed on Home (PRO-2). */
export async function listSuggestions(
  tx: Tx,
  input: { status: "open" | "muted" } = { status: "open" },
): Promise<Suggestion[]> {
  const rows = await repository.listByStatus(tx, { status: input.status, limit: LIST_LIMIT });
  return rankSuggestions(rows.flatMap(listedView));
}

export async function listOpenSuggestions(tx: Tx): Promise<Suggestion[]> {
  return await listSuggestions(tx, { status: "open" });
}

const ALLOWED_FROM: Record<SuggestionDecision, readonly string[]> = {
  accept: ["open"],
  dismiss: ["open"],
  mute: ["open", "dismissed", "accepted"],
  unmute: ["muted"],
};

/**
 * The owner's decision (PRO-3). Accept performs the action and links its task; dismiss holds until
 * the facts change; mute holds whatever the facts until unmuted; unmute resolves the suggestion so
 * the next scan opens it again if it still applies. Throws 404 for an unknown id and 409 when the
 * suggestion is no longer in a state the decision applies to.
 */
export async function decideSuggestion(
  tx: Tx,
  input: { userId: string; id: string; action: SuggestionDecision; at: Date },
): Promise<SuggestionDecisionResult> {
  const { userId, id, action, at } = input;
  const row = await repository.lockSuggestion(tx, id);
  if (row === undefined) throw errors.notFound();
  if (!ALLOWED_FROM[action].includes(row.status)) {
    throw errors.conflict("suggestion_changed", "This suggestion changed. Reload to see it.");
  }
  if (action === "accept") {
    const taskId = await actOn(tx, { userId, row });
    await repository.recordDecision(tx, { id, status: "accepted", at, actedBy: "owner", taskId });
    return { status: "accepted", taskId };
  }
  const status = { dismiss: "dismissed", mute: "muted", unmute: "resolved" }[action];
  const { acted_by: actedBy, task_id: taskId } = row;
  const keepsAction = action === "mute" && row.status === "accepted";
  await repository.recordDecision(tx, {
    ...{ id, status, at },
    actedBy: keepsAction ? actedBy : null,
    taskId: keepsAction ? taskId : null,
  });
  return parseOutput(suggestionDecisionResultSchema, {
    status,
    taskId: keepsAction ? taskId : null,
  });
}
