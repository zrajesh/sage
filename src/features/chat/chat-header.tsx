"use client";
/**
 * The conversation header with its actions wired to the server (design 04 section 5): rename,
 * pin or unpin, move to project, export as Markdown, archive or restore, delete. A failure shows a danger toast
 * and leaves the chat as it was. Public: ChatHeader.
 */
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import type { ChatProject, ConversationDetail } from "@/contracts/chat";
import { saveBlob } from "@/features/shell/save-file";
import { deleteConversation, patchConversation, pinConversation } from "./api";
import { ConversationHeader } from "./conversation-header";
import { conversationMarkdown, markdownFileName } from "./export-markdown";

type Props = {
  id: string;
  detail: ConversationDetail;
  /** The list shows the change (title, order, pinned group). */
  onChanged: () => void;
  rename: (title: string) => void;
  setArchived: (isArchived: boolean) => void;
  setPinned: (isPinned: boolean) => void;
  setProject: (project: ChatProject | null) => void;
};

const UPDATE_FAILED = "Could not update the chat";

export function ChatHeader(props: Props) {
  const { id, detail, onChanged, rename, setArchived, setPinned, setProject } = props;
  const router = useRouter();
  const toast = useToast();
  const { title, isArchived, isPinned, project } = detail;
  const fail = (message: string) => {
    toast({ tone: "danger", title: message });
  };
  const onRename = async (next: string) => {
    if (!(await patchConversation(id, { title: next }))) {
      fail("Could not rename the chat");
      return;
    }
    rename(next);
    onChanged();
  };
  const onToggleArchive = async () => {
    if (!(await patchConversation(id, { isArchived: !isArchived }))) {
      fail(UPDATE_FAILED);
      return;
    }
    setArchived(!isArchived);
    onChanged();
  };
  const onTogglePin = async () => {
    const failure = await pinConversation(id, !isPinned);
    if (failure !== undefined) {
      fail(failure);
      return;
    }
    setPinned(!isPinned);
    onChanged();
  };
  const onMove = async (next: ChatProject | null) => {
    if (!(await patchConversation(id, { projectId: next?.id ?? null }))) {
      fail("Could not move the chat");
      return;
    }
    setProject(next);
    onChanged();
  };
  const onExport = () => {
    const blob = new Blob([conversationMarkdown(detail)], { type: "text/markdown;charset=utf-8" });
    saveBlob(blob, markdownFileName(title));
  };
  const onDelete = async () => {
    if (!(await deleteConversation(id))) {
      fail("Could not delete the chat");
      return;
    }
    onChanged();
    router.push("/chat");
  };
  return (
    <ConversationHeader
      title={title}
      isArchived={isArchived}
      isPinned={isPinned}
      project={project}
      onMove={onMove}
      onRename={(next) => void onRename(next)}
      onTogglePin={() => void onTogglePin()}
      onExport={onExport}
      onToggleArchive={() => void onToggleArchive()}
      onDelete={() => void onDelete()}
    />
  );
}
