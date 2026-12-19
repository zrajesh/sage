/** Chat list screen. The active conversations are loaded on the server (ADR-146). */
import { ChatWorkspace } from "@/features/chat/chat-workspace";
import { firstConversationList } from "./first-list";

export default async function ChatPage() {
  return <ChatWorkspace activeId={undefined} initialList={await firstConversationList()} />;
}
