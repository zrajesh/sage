/** Conversation screen. */
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChatWorkspace } from "@/features/chat/chat-workspace";

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <ChatWorkspace activeId={id} />;
}
