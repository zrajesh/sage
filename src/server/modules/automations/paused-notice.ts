/**
 * The notice that Sage paused an automation after repeated failures (AUT-5, NTF-4).
 * Public: notifyPaused.
 */
import { AUTO_PAUSE_FAILURES } from "@/contracts/automations";
import { notify } from "@/server/modules/notifications/service";
import type { Tx } from "@/server/platform/db/tx";
import * as repository from "./repository";

/** Tells the owner Sage paused an automation (AUT-5, NTF-4); the same pause notifies once a day. */
export async function notifyPaused(
  tx: Tx,
  input: { userId: string; automationId: string },
): Promise<void> {
  const { userId, automationId } = input;
  const name = (await repository.findDefinition(tx, automationId))?.name ?? "An automation";
  await notify(tx, {
    userId,
    type: "automation_paused",
    priority: "high",
    title: `"${name}" was paused`,
    reason: `It failed ${AUTO_PAUSE_FAILURES} times in a row. Open it to see why, then resume it.`,
    link: `/automations/${automationId}`,
    dedupeKey: `automation_paused:${automationId}`,
  });
}
