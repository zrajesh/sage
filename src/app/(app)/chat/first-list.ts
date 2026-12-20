/** The first page of the active conversation list for the chat pages, loaded on the server (ADR-146). */
import { conversationPage, FIRST_LIST_PATH, type ConversationPage } from "@/features/chat/api";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { listConversationsResponse } from "@/server/modules/conversations/endpoints";
import { initialData, pageRequest } from "@/server/platform/http/initial-data";

export async function firstConversationList(): Promise<ConversationPage | undefined> {
  const userId = await requirePageSession();
  return await initialData(
    () => listConversationsResponse({ request: pageRequest(FIRST_LIST_PATH), userId }),
    conversationPage,
  );
}
