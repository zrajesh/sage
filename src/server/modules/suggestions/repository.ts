/**
 * Suggestion and scan rows (ADR-083). Every query runs in an owner transaction (row-level security)
 * except `listScanOwners`, which reads owner ids alone in the reconciler's read-only mode.
 * Public: listScanOwners, insertScan, finishScan, upsertFinding, resolveMissing, listByStatus,
 * type SuggestionRow.
 */
import type { Evidence } from "@/contracts/suggestions";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Db, Tx } from "@/server/platform/db/tx";

export type SuggestionRow = {
  id: string;
  kind: string;
  title: string;
  reason: string;
  evidence: unknown;
  weight: number;
  status: string;
  detected_at: Date;
};

/** Every owner's id, read in a reconciler transaction (the `users_reconcile` policy). */
export async function listScanOwners(db: Db): Promise<string[]> {
  return await db.begin(async (tx) => {
    await tx`select set_config('app.reconciler', 'on', true)`;
    const rows = await tx<{ id: string }[]>`select id from users order by id`;
    return rows.map(({ id }) => id);
  });
}

/** The scan for the owner's date: made once, then the same row. Returns its id and whether it is new. */
export async function insertScan(
  tx: Tx,
  input: { userId: string; scanDate: string },
): Promise<{ id: string; isNew: boolean }> {
  const { userId, scanDate } = input;
  const inserted = await tx<{ id: string }[]>`
    insert into suggestion_scans (id, user_id, scan_date) values (${uuidv7()}, ${userId}, ${scanDate})
    on conflict (user_id, scan_date) do nothing returning id`;
  const [row] = inserted;
  if (row !== undefined) {
    return { id: row.id, isNew: true };
  }
  const [existing] = await tx<{ id: string }[]>`
    select id from suggestion_scans where user_id = ${userId} and scan_date = ${scanDate}`;
  if (existing === undefined) {
    throw new Error("Scan row vanished");
  }
  return { id: existing.id, isNew: false };
}

export async function finishScan(tx: Tx, input: { id: string; at: Date }): Promise<void> {
  const { id, at } = input;
  await tx`update suggestion_scans set finished_at = ${at} where id = ${id}`;
}

export type FindingRow = {
  userId: string;
  kind: string;
  subjectKey: string;
  title: string;
  reason: string;
  evidence: Evidence[];
  weight: number;
  factsHash: string;
  at: Date;
};

/**
 * Records a finding. A dismissed or accepted suggestion keeps its status while its facts are the
 * same (PRO-5); new facts, or a finding that had been resolved, open it again.
 */
export async function upsertFinding(tx: Tx, finding: FindingRow): Promise<void> {
  const { userId, kind, subjectKey, title, reason, evidence, weight, factsHash, at } = finding;
  await tx`
    insert into suggestions
      (id, user_id, kind, subject_key, title, reason, evidence, weight, facts_hash, status, detected_at)
    values (${uuidv7()}, ${userId}, ${kind}, ${subjectKey}, ${title}, ${reason},
      ${tx.json(evidence)}, ${weight}, ${factsHash}, 'open', ${at})
    on conflict (user_id, kind, subject_key) do update set
      title = excluded.title,
      reason = excluded.reason,
      evidence = excluded.evidence,
      weight = excluded.weight,
      status = case
        when suggestions.status in ('dismissed', 'accepted')
          and suggestions.facts_hash = excluded.facts_hash then suggestions.status
        else 'open' end,
      decided_at = case
        when suggestions.status in ('dismissed', 'accepted')
          and suggestions.facts_hash = excluded.facts_hash then suggestions.decided_at
        else null end,
      detected_at = case
        when suggestions.status = 'open' then suggestions.detected_at
        when suggestions.status in ('dismissed', 'accepted')
          and suggestions.facts_hash = excluded.facts_hash then suggestions.detected_at
        else excluded.detected_at end,
      facts_hash = excluded.facts_hash,
      updated_at = now()`;
}

/**
 * Resolves open suggestions of a kind that the latest read no longer finds. Dismissed and accepted
 * ones keep their status, so a dismissal still holds if the same facts are found again (PRO-5).
 */
export async function resolveMissing(
  tx: Tx,
  input: { kind: string; keep: string[]; at: Date },
): Promise<number> {
  const { kind, keep, at } = input;
  const rows = await tx`
    update suggestions set status = 'resolved', decided_at = ${at}, updated_at = now()
    where kind = ${kind} and status = 'open' and not (subject_key = any(${keep}::text[]))
    returning id`;
  return rows.count;
}

export async function listByStatus(
  tx: Tx,
  input: { status: string; limit: number },
): Promise<SuggestionRow[]> {
  const { status, limit } = input;
  return await tx<SuggestionRow[]>`
    select id, kind, title, reason, evidence, weight, status, detected_at from suggestions
    where status = ${status}
    order by weight desc, detected_at desc, id limit ${limit}`;
}
