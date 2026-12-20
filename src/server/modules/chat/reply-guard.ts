/**
 * One reply at a time per conversation, so two tabs cannot interleave messages. Held in this
 * process (the app runs as one server process, ADR-016). Responsibility: claim a conversation while
 * its reply is being set up and streamed, and release it when the stream ends or when setting up the
 * reply throws, so a failed start never leaves the conversation locked (audit B4).
 * Public: createReplyGuard, ReplyGuard.
 */
export type ReplyGuard = {
  isActive: (conversationId: string) => boolean;
  /**
   * Claims the conversation and runs `start` with the release function. When `start` throws, the
   * claim is released and the error rethrown; otherwise `start` owns the release.
   */
  claim: <T>(conversationId: string, start: (release: () => void) => T) => T;
};

export function createReplyGuard(): ReplyGuard {
  const active = new Set<string>();
  return {
    isActive: (conversationId) => active.has(conversationId),
    claim: (conversationId, start) => {
      active.add(conversationId);
      let isReleased = false;
      // Only the first call counts, so a late second call never frees a newer reply's claim.
      const release = () => {
        if (isReleased) return;
        isReleased = true;
        active.delete(conversationId);
      };
      try {
        return start(release);
      } catch (error) {
        release();
        throw error;
      }
    },
  };
}
