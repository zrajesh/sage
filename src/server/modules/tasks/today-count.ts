/**
 * The Tasks badge (design 03, ADR-182). Responsibility: count the top-level tasks the Today view
 * lists, with the same filter and the owner's own today, so the badge and the view agree.
 * Public: countTasksDueToday. Takes a transaction from withOwner().
 */
import { ownerToday } from "@/server/modules/access/service";
import type { Tx } from "@/server/platform/db/tx";
import { viewFilter } from "./repository";

export async function countTasksDueToday(tx: Tx): Promise<number> {
  const where = viewFilter(tx, { view: "today", today: await ownerToday(tx) });
  const [row] = await tx<{ count: number }[]>`
    select count(*)::int as count from tasks where parent_id is null and ${where}`;
  return row?.count ?? 0;
}
