/**
 * Memory extraction workflow (MEM-2, architecture 07 section 1, ADR-040, ADR-107). Responsibility:
 * read the source by id and run extraction on it: the owner's message after a chat turn, or the mail
 * and calendar items of a daily briefing, which are outside text and only ever become candidates
 * for review. Input is ids only. A source that is gone (edited away, deleted) ends the work quietly;
 * anything else that fails is retried by the dispatcher. Re-running is safe: saving skips exact
 * duplicates of known memories.
 * Public: extractMemories.
 */
import * as z from "zod/mini";
import { briefingEventText } from "@/server/modules/briefings/service";
import { ownerMessageText } from "@/server/modules/conversations/service";
import { runExtraction } from "@/server/modules/memory/service";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";

const messageInput = z.object({ conversationId: z.uuid(), messageId: z.uuid() });
const briefingInput = z.object({ briefingId: z.uuid() });

async function fromMessage(userId: string, input: z.infer<typeof messageInput>): Promise<void> {
  const { conversationId, messageId } = input;
  const text = await withOwner(getDb(), userId, (tx) =>
    ownerMessageText(tx, { conversationId, messageId }),
  );
  if (text === undefined) {
    return;
  }
  await runExtraction({ userId, text, origin: "owner", source: { conversationId, messageId } });
}

async function fromBriefing(userId: string, briefingId: string): Promise<void> {
  const text = await withOwner(getDb(), userId, (tx) => briefingEventText(tx, briefingId));
  if (text === undefined) {
    return;
  }
  const source = { referenceId: briefingId };
  await runExtraction({ userId, text, origin: "outside", source, sourceKind: "event" });
}

export const extractMemories: WorkflowHandler = async ({ userId, input }) => {
  const { success: isMessage, data: message } = messageInput.safeParse(input);
  if (isMessage) {
    await fromMessage(userId, message);
    return;
  }
  const { success: isBriefing, data: briefing } = briefingInput.safeParse(input);
  if (isBriefing) {
    await fromBriefing(userId, briefing.briefingId);
    return;
  }
  throw new PermanentWorkflowError("invalid_input");
};
