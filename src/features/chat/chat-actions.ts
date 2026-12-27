"use client";
/**
 * The chat actions shared by the conversation header and the list row menu (design 04 sections 4
 * and 5): rename, pin or unpin, move to project, archive or restore, delete. Each one saves first;
 * a failure shows a danger toast and changes nothing, a success reports the change.
 * Public: useChatActions, ChatChange.
 */
import { useToast } from "@/components/ui/toast";
import { announceChatsChanged } from "@/features/shell/chats-changed";
import type { ChatProject } from "@/contracts/chat";
import { deleteConversation, patchConversation, pinConversation } from "./api";
import type { LoadAction } from "./conversation-state";

/** A saved change to a chat's title, archive state, pin or project, as the open chat applies it. */
export type ChatChange = Extract<LoadAction, { type: "title" | "archived" | "pinned" | "project" }>;

type Target = { id: string; isArchived: boolean; isPinned: boolean };

type Options = {
  /** Called after the server saved the change. */
  onChange: (change: ChatChange) => void;
  /** Called after the server removed the chat. */
  onDeleted: () => void;
};

const UPDATE_FAILED = "Could not update the chat";

export function useChatActions(target: Target, options: Options) {
  const { id, isArchived, isPinned } = target;
  const { onChange: applyChange, onDeleted: applyDeleted } = options;
  const toast = useToast();
  const onChange = (change: ChatChange) => {
    applyChange(change);
    announceChatsChanged();
  };
  const onDeleted = () => {
    applyDeleted();
    announceChatsChanged();
  };
  const fail = (title: string) => {
    toast({ tone: "danger", title });
  };
  return {
    rename: async (title: string) => {
      if (await patchConversation(id, { title })) onChange({ type: "title", title });
      else fail("Could not rename the chat");
    },
    toggleArchive: async () => {
      const next = !isArchived;
      if (await patchConversation(id, { isArchived: next }))
        onChange({ type: "archived", isArchived: next });
      else fail(UPDATE_FAILED);
    },
    togglePin: async () => {
      const failure = await pinConversation(id, !isPinned);
      if (failure === undefined) onChange({ type: "pinned", isPinned: !isPinned });
      else fail(failure);
    },
    move: async (project: ChatProject | null) => {
      if (await patchConversation(id, { projectId: project?.id ?? null }))
        onChange({ type: "project", project });
      else fail("Could not move the chat");
    },
    remove: async () => {
      if (await deleteConversation(id)) onDeleted();
      else fail("Could not delete the chat");
    },
  };
}
