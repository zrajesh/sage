/** The active conversation list for the chat pages, loaded on the server (ADR-146). */
import type { ConversationSummary } from "@/contracts/chat";
import { conversationItems, FIRST_LIST_PATH } from "@/features/chat/api";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { listConversationsResponse } from "@/server/modules/conversations/endpoints";
import { initialData, pageRequest } from "@/server/platform/http/initial-data";

export async function firstConversationList(): Promise<ConversationSummary[] | undefined> {
  const userId = await requirePageSession();
  return await initialData(
    () => listConversationsResponse({ request: pageRequest(FIRST_LIST_PATH), userId }),
    conversationItems,
  );
}
