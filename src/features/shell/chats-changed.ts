/**
 * A browser event that says the owner's chats changed (renamed, pinned, moved, archived, deleted),
 * so lists outside the chat screen, such as the sidebar's Pinned and Recent, load again.
 * Public: announceChatsChanged, CHATS_CHANGED_EVENT.
 */
export const CHATS_CHANGED_EVENT = "sage:chats-changed";

export function announceChatsChanged(): void {
  window.dispatchEvent(new Event(CHATS_CHANGED_EVENT));
}
