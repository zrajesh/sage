/**
 * Memory extraction workflow (MEM-2, architecture 07 section 1, ADR-040). Responsibility: read the
 * owner's message by id and run extraction on it. Input is ids only. A message that is gone (edited
 * away, conversation deleted) ends the work quietly; anything else that fails is retried by the
 * dispatcher. Re-running is safe: saving skips exact duplicates of known memories.
 * Public: extractMemories.
 */
import { z } from "zod";
import { ownerMessageText } from "@/server/modules/conversations/service";
import { runExtraction } from "@/server/modules/memory/service";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";

const inputSchema = z.object({ conversationId: z.uuid(), messageId: z.uuid() });

export const extractMemories: WorkflowHandler = async ({ userId, input }) => {
  const { success, data } = inputSchema.safeParse(input);
  if (!success) {
    throw new PermanentWorkflowError("invalid_input");
  }
  const { conversationId, messageId } = data;
  const text = await withOwner(getDb(), userId, (tx) =>
    ownerMessageText(tx, { conversationId, messageId }),
  );
  if (text === undefined) {
    return;
  }
  await runExtraction({ userId, text, origin: "owner", source: { conversationId, messageId } });
};
