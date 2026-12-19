/**
 * Conversation summary workflow (CHAT-8, ADR-099). Responsibility: write the rolling summary of a
 * chat's older messages after a reply made one due. Input is ids only. A chat that is gone, or no
 * longer needs a summary (an edit removed messages), ends the work quietly; a model that is busy or
 * out of quota is retried by the dispatcher. Re-running is safe: an older summary never replaces a
 * newer one. Public: summarizeChat.
 */
import * as z from "zod/mini";
import { summarizeConversation } from "@/server/modules/chat/summary";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";
import { getChatModel } from "@/server/platform/llm/chat-model";

const inputSchema = z.object({ conversationId: z.uuid() });

export const summarizeChat: WorkflowHandler = async ({ userId, input }) => {
  const { success, data } = inputSchema.safeParse(input);
  if (!success) {
    throw new PermanentWorkflowError("invalid_input");
  }
  const outcome = await summarizeConversation(getChatModel(), { userId, ...data });
  if (outcome === "model_unavailable") {
    throw new Error("The model was not available for the summary.");
  }
  // No route accepts this request (data class or size): retrying cannot help.
  if (outcome === "no_route" || outcome === "empty") {
    throw new PermanentWorkflowError(outcome === "empty" ? "empty_summary" : "no_route");
  }
};
