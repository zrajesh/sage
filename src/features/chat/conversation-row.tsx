"use client";
/**
 * One chat in the list (design 04 section 4): title, preview, project, date, and the row menu
 * (Rename, Pin or Unpin, Move to project, Archive or Restore, Delete). The menu button shows on
 * hover or focus with a mouse and always on touch (design 05, row actions).
 * Public: ConversationRow, RowEvents.
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DropdownMenu, type MenuItem } from "@/components/ui/menu";
import type { ConversationSummary } from "@/contracts/chat";
import { useHydrated } from "@/features/shell/use-hydrated";
import { useChatActions, type ChatChange } from "./chat-actions";
import { plainText } from "./markdown";
import { PinIcon } from "./pin-icon";

// Loaded on first use: most visits never rename or move a chat from the list.
const MoveToProjectDialog = dynamic(
  () => import("./move-project-dialog").then((module) => module.MoveToProjectDialog),
  { ssr: false },
);
const RenameChatDialog = dynamic(
  () => import("./rename-dialog").then((module) => module.RenameChatDialog),
  { ssr: false },
);

/** What the list hears about a row's saved changes. */
export type RowEvents = {
  onChange: (id: string, change: ChatChange) => void;
  onDeleted: (id: string) => void;
};

type Open = "none" | "rename" | "move" | "delete";

function RowLink({ item, isActive }: { item: ConversationSummary; isActive: boolean }) {
  const { id, title, preview, updatedAt, isPinned, project } = item;
  // The short date follows the browser's language and time zone, so it appears once interactive.
  const isHydrated = useHydrated();
  return (
    <Link
      href={`/chat/${id}`}
      aria-current={isActive ? "page" : undefined}
      className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md py-2 pr-1 pl-3 focus-ring"
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1">
          {isPinned ? <PinIcon /> : null}
          <span className="truncate font-medium">{title}</span>
          {isPinned ? <span className="sr-only">, pinned</span> : null}
        </span>
        <time dateTime={updatedAt} className="shrink-0 text-xs text-muted">
          {isHydrated
            ? new Date(updatedAt).toLocaleDateString([], { month: "short", day: "numeric" })
            : ""}
        </time>
      </span>
      <span className="flex min-w-0 items-center gap-2 text-sm text-muted">
        <span className="min-w-0 flex-1 truncate">
          {preview === "" ? "No messages yet" : plainText(preview)}
        </span>
        {project === null ? null : (
          <span className="max-w-32 shrink-0 truncate rounded-full border border-border px-2 text-xs">
            <span className="sr-only">Project: </span>
            {project.name}
          </span>
        )}
      </span>
    </Link>
  );
}

type Actions = ReturnType<typeof useChatActions>;

/** The row menu; Delete sits last, after a separator (design 02, menu). */
function rowMenu(item: ConversationSummary, setOpen: (open: Open) => void, actions: Actions) {
  const { isArchived, isPinned } = item;
  const items: MenuItem[] = [
    {
      label: "Rename",
      onSelect: () => {
        setOpen("rename");
      },
    },
    // An archived chat is restored before it can be pinned (design 03).
    ...(isArchived
      ? []
      : [{ label: isPinned ? "Unpin" : "Pin", onSelect: () => void actions.togglePin() }]),
    {
      label: "Move to project",
      onSelect: () => {
        setOpen("move");
      },
    },
    { label: isArchived ? "Restore" : "Archive", onSelect: () => void actions.toggleArchive() },
    {
      label: "Delete",
      isDestructive: true,
      onSelect: () => {
        setOpen("delete");
      },
    },
  ];
  return items;
}

type Props = { item: ConversationSummary; isActive: boolean; events: RowEvents };

export function ConversationRow({ item, isActive, events }: Props) {
  const { id, title, isArchived, isPinned, project } = item;
  const { onChange, onDeleted } = events;
  const [open, setOpen] = useState<Open>("none");
  const close = () => {
    setOpen("none");
  };
  const actions = useChatActions(
    { id, isArchived, isPinned },
    {
      onChange: (change) => {
        onChange(id, change);
      },
      onDeleted: () => {
        onDeleted(id);
      },
    },
  );
  const items = rowMenu(item, setOpen, actions);
  const { rename, move, remove } = actions;
  return (
    <li
      className={`group flex items-center rounded-md hover:bg-surface-2 ${isActive ? "bg-surface-2" : ""}`}
    >
      <RowLink item={item} isActive={isActive} />
      <div className="shrink-0 pr-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 coarse:opacity-100">
        <DropdownMenu label={`Actions for ${title}`} items={items} />
      </div>
      {open === "rename" ? (
        <RenameChatDialog title={title} onClose={close} onRename={rename} />
      ) : null}
      {open === "move" ? (
        <MoveToProjectDialog current={project} onClose={close} onMove={move} />
      ) : null}
      <ConfirmDialog
        open={open === "delete"}
        title="Delete this chat?"
        description="The conversation and its messages are removed for good."
        onClose={close}
        confirmLabel="Delete chat"
        onConfirm={() => {
          close();
          void remove();
        }}
      />
    </li>
  );
}
