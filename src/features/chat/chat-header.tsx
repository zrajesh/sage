"use client";
/**
 * The conversation header with its actions wired to the server (design 04 section 5): rename,
 * pin or unpin, move to project, export as Markdown, archive or restore, delete. A failure shows a
 * danger toast and leaves the chat as it was. Public: ChatHeader.
 */
import { useRouter } from "next/navigation";
import type { ConversationDetail } from "@/contracts/chat";
import { saveBlob } from "@/features/shell/save-file";
import { useChatActions, type ChatChange } from "./chat-actions";
import { ConversationHeader } from "./conversation-header";
import { conversationMarkdown, markdownFileName } from "./export-markdown";

type Props = {
  id: string;
  detail: ConversationDetail;
  /** The list shows the change (title, order, pinned group). */
  onChanged: () => void;
  /** Applies a saved change to the open chat. */
  apply: (change: ChatChange) => void;
};

export function ChatHeader({ id, detail, onChanged, apply }: Props) {
  const router = useRouter();
  const { title, isArchived, isPinned, project } = detail;
  const actions = useChatActions(
    { id, isArchived, isPinned },
    {
      onChange: (change) => {
        apply(change);
        onChanged();
      },
      onDeleted: () => {
        onChanged();
        router.push("/chat");
      },
    },
  );
  const onExport = () => {
    const blob = new Blob([conversationMarkdown(detail)], { type: "text/markdown;charset=utf-8" });
    saveBlob(blob, markdownFileName(title));
  };
  return (
    <ConversationHeader
      title={title}
      isArchived={isArchived}
      isPinned={isPinned}
      project={project}
      onMove={actions.move}
      onRename={(next) => void actions.rename(next)}
      onTogglePin={() => void actions.togglePin()}
      onExport={onExport}
      onToggleArchive={() => void actions.toggleArchive()}
      onDelete={() => void actions.remove()}
    />
  );
}
