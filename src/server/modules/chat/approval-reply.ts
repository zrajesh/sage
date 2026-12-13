/**
 * Chat follow-up after an approval decision (CHAT-6, ADR-101). Responsibility: when the owner
 * approves a call a chat reply waits for, make the call again with the stored input (the approval
 * is used once, by the executor) and add a reply with its tool block and confirmation; when they
 * reject it, add a short reply saying it was not done. Requests from background runs are left to
 * their workflow. Public: replyAfterDecision(input).
 */
import { findApproval } from "@/server/modules/approvals/service";
import { appendMessage, turnOfRun } from "@/server/modules/conversations/service";
import { streamRunConversation } from "@/server/modules/usage/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
import { chatTools, rejectedText } from "./tools";

type Turn = {
  conversationId: string;
  runId: string;
  ownerMessage: { id: string; content: string };
  approval: { target: string; input: unknown };
};

async function chatTurnOf(db: Db, userId: string, approvalId: string): Promise<Turn | undefined> {
  return await withOwner(db, userId, async (tx) => {
    const approval = await findApproval(tx, approvalId);
    if (approval === undefined) return undefined;
    const { runId } = approval;
    const conversationId = await streamRunConversation(tx, runId);
    if (conversationId === undefined) return undefined;
    const ownerMessage = await turnOfRun(tx, { conversationId, runId });
    return ownerMessage === undefined
      ? undefined
      : { conversationId, runId, ownerMessage, approval };
  });
}

async function answer(
  db: Db,
  input: { userId: string; approvalId: string; decision: "approved" | "rejected" },
): Promise<boolean> {
  const { userId, approvalId, decision } = input;
  const turn = await chatTurnOf(db, userId, approvalId);
  if (turn === undefined) return false;
  const { conversationId, runId, ownerMessage, approval } = turn;
  const { id: messageId, content: ownerText } = ownerMessage;
  const { input: stored, target } = approval;
  const reply =
    decision === "approved"
      ? await chatTools({ db, userId, runId, conversationId, messageId, ownerText }).runApproved({
          id: approvalId,
          input: stored,
        })
      : { text: rejectedText(target), block: undefined };
  const { text, block } = reply;
  const tools = block === undefined ? [] : [block];
  await withOwner(db, userId, (tx) =>
    appendMessage(tx, { userId, conversationId, role: "assistant", content: text, tools, runId }),
  );
  return true;
}

/**
 * Answers a decision in the chat that asked for it. Returns whether a reply was added; a failure is
 * logged and never undoes the decision the owner made.
 */
export async function replyAfterDecision(
  db: Db,
  input: { userId: string; approvalId: string; decision: "approved" | "rejected" },
): Promise<boolean> {
  try {
    return await answer(db, input);
  } catch (error: unknown) {
    log("error", "chat.approval_reply_failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
    return false;
  }
}
