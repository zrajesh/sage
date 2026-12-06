/**
 * Suggestions (PRO-1, PRO-2, PRO-5; ADR-083). Responsibility: plan one scan per owner and day, run
 * the detectors and keep one suggestion per subject: new facts open it, the same facts keep a
 * dismissal, and an open one that is no longer found is resolved. Lists the open suggestions,
 * checked against the contract. Public: planScans, runScan, listOpenSuggestions, scanDepsFor,
 * type ScanDeps.
 */
import { createHash } from "node:crypto";
import { suggestionSchema, type Suggestion } from "@/contracts/suggestions";
import { ownerToday } from "@/server/modules/access/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { parseOutput } from "@/server/platform/http/output";
import type { Finding } from "./detectors";
import * as repository from "./repository";
import { gatherFindings, type ScanDeps } from "./scan";

export type { ScanDeps } from "./scan";
export { scanDepsFor } from "./deps";

const LIST_LIMIT = 20;

/** Queues today's scan for every owner that has none yet. Returns how many were queued. */
export async function planScans(db: Db): Promise<number> {
  const owners = await repository.listScanOwners(db);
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

export type ScanSummary = { found: number; resolved: number; skipped: string[] };

/**
 * Runs every detector and records what they found in one short transaction. A detector whose
 * source could not be read changes nothing of its kind. Finishes the scan row when given.
 */
export async function runScan(deps: ScanDeps, scanId?: string): Promise<ScanSummary> {
  const { db, userId, now } = deps;
  const results = await gatherFindings(deps);
  const at = now();
  return await withOwner(db, userId, async (tx) => {
    const summary: ScanSummary = { found: 0, resolved: 0, skipped: [] };
    for (const { kind, findings } of results) {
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
      const keep = findings.map(({ subjectKey }) => subjectKey);
      summary.resolved += await repository.resolveMissing(tx, { kind, keep, at });
    }
    if (scanId !== undefined) {
      await repository.finishScan(tx, { id: scanId, at });
    }
    return summary;
  });
}

function viewOf(row: repository.SuggestionRow): Suggestion {
  const { id, kind, title, reason, evidence, weight, status, detected_at } = row;
  return parseOutput(suggestionSchema, {
    ...{ id, kind, title, reason, evidence, weight, status },
    detectedAt: detected_at.toISOString(),
  });
}

/** Open suggestions, most urgent first (the ranking itself is task 7.2). */
export async function listOpenSuggestions(tx: Tx): Promise<Suggestion[]> {
  const rows = await repository.listByStatus(tx, { status: "open", limit: LIST_LIMIT });
  return rows.map(viewOf);
}
