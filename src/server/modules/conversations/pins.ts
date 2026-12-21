/** Pinned chats (design 03 Pinned, design 04 section 4; ADR-173): at most five, never archived. */
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";

/** Pinned chats the sidebar and the chat list show (design 03: up to 5 pinned). */
export const MAX_PINNED_CONVERSATIONS = 5;

export async function assertPinnable(
  tx: Tx,
  input: { userId: string; id: string; isRestoring: boolean },
): Promise<void> {
  const { userId, id, isRestoring } = input;
  const count = await repository.countPinnedLocked(tx, userId);
  const conversation = await repository.findConversation(tx, id);
  if (conversation === undefined) {
    throw errors.notFound();
  }
  const { pinned_at, archived_at } = conversation;
  if (pinned_at !== null) return;
  if (archived_at !== null && !isRestoring) {
    throw errors.conflict("archived", "Restore this chat before pinning it.");
  }
  if (count >= MAX_PINNED_CONVERSATIONS) {
    throw errors.conflict(
      "pin_limit",
      `You can pin up to ${MAX_PINNED_CONVERSATIONS} chats. Unpin one first.`,
    );
  }
}
