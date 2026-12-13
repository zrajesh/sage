/**
 * Owner ids for daily per-owner work (suggestion scans, memory expiry). Public: listOwnerIds.
 * Reads ids alone in the reconciler's read-only mode; the per-owner work then runs in withOwner().
 */
import type { Db } from "./tx";

export async function listOwnerIds(db: Db): Promise<string[]> {
  return await db.begin(async (tx) => {
    await tx`select set_config('app.reconciler', 'on', true)`;
    const rows = await tx<{ id: string }[]>`select id from users order by id`;
    return rows.map(({ id }) => id);
  });
}
