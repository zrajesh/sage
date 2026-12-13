/**
 * Briefing storage (ADR-073). One row per owner, kind and period; saving again for the same period
 * replaces the content. Public: saveBriefing, findBriefing, latestBriefing, listBriefings,
 * type BriefingRow.
 * Takes a transaction from withOwner().
 */
import { uuidv7 } from "@/server/platform/db/ids";
import { toJsonValue } from "@/server/platform/db/json";
import type { Tx } from "@/server/platform/db/tx";

export type BriefingKind = "daily" | "weekly";

export type BriefingRow = {
  id: string;
  kind: BriefingKind;
  periodStart: string;
  periodEnd: string;
  content: unknown;
  generatedAt: Date;
};

const COLUMNS = `id, kind, period_start::text as "periodStart", period_end::text as "periodEnd",
  content, generated_at as "generatedAt"`;

export async function saveBriefing(
  tx: Tx,
  input: {
    userId: string;
    kind: BriefingKind;
    from: string;
    to: string;
    content: unknown;
    generatedAt: Date;
  },
): Promise<BriefingRow> {
  const { userId, kind, from, to, content, generatedAt } = input;
  const rows = await tx<BriefingRow[]>`
    insert into briefings (id, user_id, kind, period_start, period_end, content, generated_at)
    values (${uuidv7()}, ${userId}, ${kind}, ${from}::date, ${to}::date, ${tx.json(toJsonValue(content))},
      ${generatedAt})
    on conflict (user_id, kind, period_start) do update
      set period_end = excluded.period_end, content = excluded.content,
        generated_at = excluded.generated_at, updated_at = now()
    returning ${tx.unsafe(COLUMNS)}`;
  const [row] = rows;
  if (row === undefined) {
    throw new Error("Briefing was not saved");
  }
  return row;
}

export async function findBriefing(tx: Tx, id: string): Promise<BriefingRow | undefined> {
  const rows = await tx<
    BriefingRow[]
  >`select ${tx.unsafe(COLUMNS)} from briefings where id = ${id}`;
  return rows[0];
}

export async function latestBriefing(tx: Tx, kind: BriefingKind): Promise<BriefingRow | undefined> {
  const rows = await tx<BriefingRow[]>`
    select ${tx.unsafe(COLUMNS)} from briefings where kind = ${kind}
    order by period_start desc limit 1`;
  return rows[0];
}

export async function listBriefings(
  tx: Tx,
  input: { kind: BriefingKind; limit: number },
): Promise<BriefingRow[]> {
  const { kind, limit } = input;
  return await tx<BriefingRow[]>`
    select ${tx.unsafe(COLUMNS)} from briefings where kind = ${kind}
    order by period_start desc limit ${limit}`;
}
