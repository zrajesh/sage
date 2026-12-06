/**
 * The owner's autonomy level (PRO-4, ACC-4; ADR-084), kept under the `autonomy` key of
 * `user_settings.settings`. "Suggest only" is the default. "Act on low-risk internal items" lets
 * the daily scan accept low-risk suggestions itself; it never touches approvals, so sensitive and
 * external actions still need the owner every time. Public: getAutonomy, setAutonomy.
 */
import { AUTONOMY_LEVEL_VALUES, type AutonomyLevel } from "@/contracts/suggestions";
import type { Tx } from "@/server/platform/db/tx";

const DEFAULT_LEVEL: AutonomyLevel = "suggest_only";

export async function getAutonomy(tx: Tx): Promise<AutonomyLevel> {
  const rows = await tx<{ value: string | null }[]>`
    select settings ->> 'autonomy' as value from user_settings`;
  const value = rows[0]?.value;
  return AUTONOMY_LEVEL_VALUES.find((level) => level === value) ?? DEFAULT_LEVEL;
}

export async function setAutonomy(
  tx: Tx,
  input: { userId: string; level: AutonomyLevel },
): Promise<AutonomyLevel> {
  const { userId, level } = input;
  const patch = { autonomy: level };
  await tx`
    insert into user_settings (user_id, settings) values (${userId}, ${tx.json(patch)})
    on conflict (user_id) do update
    set settings = user_settings.settings || ${tx.json(patch)}, updated_at = now()`;
  return level;
}
