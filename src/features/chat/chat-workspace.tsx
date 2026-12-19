"use client";
/** Chat screen: list and conversation side by side on desktop; one at a time on mobile. */
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { EmptyState } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { ConversationSummary } from "@/contracts/chat";
import { createConversation } from "./api";
import { ConversationList } from "./conversation-list";
import { ConversationView } from "./conversation-view";

/** `initialList` is the active conversation list the page loaded on the server (ADR-146). */
export function ChatWorkspace(props: {
  activeId: string | undefined;
  initialList: ConversationSummary[] | undefined;
}) {
  const { activeId, initialList } = props;
  const router = useRouter();
  const toast = useToast();
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => {
    setRefreshKey((key) => key + 1);
  }, []);
  const newChat = async () => {
    const id = await createConversation();
    if (id === undefined) {
      toast({ tone: "danger", title: "Could not start a chat" });
      return;
    }
    refresh();
    router.push(`/chat/${id}`);
  };
  return (
    <div className="flex flex-1 gap-6">
      <div
        className={`w-full shrink-0 md:block md:w-[300px] ${activeId === undefined ? "" : "hidden"}`}
      >
        <ConversationList
          activeId={activeId}
          refreshKey={refreshKey}
          onNew={() => void newChat()}
          initial={initialList}
        />
      </div>
      <div
        className={`min-w-0 flex-1 flex-col md:flex ${activeId === undefined ? "hidden" : "flex"}`}
      >
        {activeId === undefined ? (
          <EmptyState title="Select a chat" description="Pick a conversation or start a new one." />
        ) : (
          <ConversationView key={activeId} id={activeId} onChanged={refresh} />
        )}
      </div>
    </div>
  );
}
