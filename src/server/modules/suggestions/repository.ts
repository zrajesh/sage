/**
 * Suggestion and scan rows (ADR-083). Every query runs in an owner transaction (row-level security)
 * except `listScanOwners`, which reads owner ids alone in the reconciler's read-only mode.
 * Public: listScanOwners, insertScan, finishScan, upsertFinding, resolveMissing, listByStatus,
 * lockOpen, lockSuggestion, recordDecision, type SuggestionRow.
 */
import type { Evidence, SuggestionKind } from "@/contracts/suggestions";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Db, Tx } from "@/server/platform/db/tx";

export type SuggestionRow = {
  id: string;
  /** One of the kinds the table's check constraint allows. */
  kind: SuggestionKind;
  subject_key: string;
  title: string;
  reason: string;
  evidence: unknown;
  weight: number;
  status: string;
  acted_by: string | null;
  task_id: string | null;
  detected_at: Date;
};

const COLUMNS =
  "id, kind, subject_key, title, reason, evidence, weight, status, acted_by, task_id, detected_at";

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

/** Marks the scan finished; false when a previous attempt of it already finished it. */
export async function finishScan(tx: Tx, input: { id: string; at: Date }): Promise<boolean> {
  const { id, at } = input;
  const rows = await tx`
    update suggestion_scans set finished_at = ${at}
    where id = ${id} and finished_at is null returning id`;
  return rows.count > 0;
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
 * Records a finding. A muted suggestion stays muted whatever its facts (PRO-3); a dismissed or
 * accepted one keeps its status while its facts are the same (PRO-5); new facts, or a finding that
 * had been resolved, open it again and forget the earlier decision.
 */
export async function upsertFinding(tx: Tx, finding: FindingRow): Promise<void> {
  const { userId, kind, subjectKey, title, reason, evidence, weight, factsHash, at } = finding;
  const keeps = tx.unsafe(`(suggestions.status = 'muted'
    or (suggestions.status in ('dismissed', 'accepted')
      and suggestions.facts_hash = excluded.facts_hash))`);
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
      status = case when ${keeps} then suggestions.status else 'open' end,
      decided_at = case when ${keeps} then suggestions.decided_at else null end,
      acted_by = case when ${keeps} then suggestions.acted_by else null end,
      task_id = case when ${keeps} then suggestions.task_id else null end,
      detected_at = case
        when suggestions.status = 'open' or ${keeps} then suggestions.detected_at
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
    select ${tx.unsafe(COLUMNS)} from suggestions
    where status = ${status}
    order by weight desc, detected_at desc, id limit ${limit}`;
}

/**
 * Open suggestions locked for Sage's own decisions. Rows the owner is deciding right now are
 * skipped, and the status is checked again after the lock, so the owner's choice always wins.
 */
export async function lockOpen(tx: Tx, input: { limit: number }): Promise<SuggestionRow[]> {
  const { limit } = input;
  return await tx<SuggestionRow[]>`
    select ${tx.unsafe(COLUMNS)} from suggestions
    where status = 'open'
    order by weight desc, detected_at desc, id limit ${limit}
    for update skip locked`;
}

/** Row lock so two decisions on one suggestion apply one after the other. */
export async function lockSuggestion(tx: Tx, id: string): Promise<SuggestionRow | undefined> {
  const rows = await tx<SuggestionRow[]>`
    select ${tx.unsafe(COLUMNS)} from suggestions where id = ${id} for update`;
  return rows[0];
}

export async function recordDecision(
  tx: Tx,
  input: { id: string; status: string; at: Date; actedBy: string | null; taskId: string | null },
): Promise<void> {
  const { id, status, at, actedBy, taskId } = input;
  await tx`
    update suggestions set status = ${status}, decided_at = ${at}, acted_by = ${actedBy},
      task_id = ${taskId}, updated_at = now()
    where id = ${id}`;
}
