"use client";
/**
 * Conversation header (design 04 section 5): the title, renamed inline, and the chat menu:
 * Rename, Pin or Unpin, Move to project, Export as Markdown, Archive or Restore, and Delete with
 * confirmation. The project chip links to the chat's project.
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState, type SyntheticEvent } from "react";
import { ConfirmDialog } from "@/components/ui/dialog";
import { TextInput } from "@/components/ui/field";
import { DropdownMenu } from "@/components/ui/menu";
import type { ChatProject } from "@/contracts/chat";
import { PinIcon } from "./pin-icon";

// Loaded on first use: most visits never move a chat.
const MoveToProjectDialog = dynamic(
  () => import("./move-project-dialog").then((module) => module.MoveToProjectDialog),
  { ssr: false },
);

type EditorProps = {
  title: string;
  isEditing: boolean;
  setEditing: (isEditing: boolean) => void;
  onSave: (title: string) => void;
};

function TitleEditor(props: EditorProps) {
  const { title, isEditing, setEditing, onSave } = props;
  if (!isEditing) {
    return (
      <h1 className="min-w-0 truncate">
        <button
          type="button"
          aria-label={`Rename conversation: ${title}`}
          onClick={() => {
            setEditing(true);
          }}
          className="min-w-0 truncate rounded-sm px-1 text-left text-lg font-semibold hover:bg-surface-2"
        >
          {title}
        </button>
      </h1>
    );
  }
  // Mounted on each Rename, so the draft starts from the current title.
  return <TitleForm title={title} setEditing={setEditing} onSave={onSave} />;
}

function TitleForm(props: Omit<EditorProps, "isEditing">) {
  const { title, setEditing, onSave } = props;
  const [draft, setDraft] = useState(title);
  useEffect(() => {
    document.getElementById("conversation-title")?.focus();
  }, []);
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (next !== "" && next !== title) onSave(next);
    setEditing(false);
  };
  return (
    <form onSubmit={submit} className="min-w-0 flex-1">
      <TextInput
        id="conversation-title"
        aria-label="Conversation title"
        maxLength={120}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={submit}
        onKeyDown={(event) => {
          if (event.key === "Escape") setEditing(false);
        }}
      />
    </form>
  );
}

export type HeaderProps = {
  title: string;
  isArchived: boolean;
  isPinned: boolean;
  project: ChatProject | null;
  onRename: (title: string) => void;
  onTogglePin: () => void;
  onMove: (project: ChatProject | null) => Promise<void>;
  onExport: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
};

function PinnedMark() {
  return (
    <span className="shrink-0 text-muted" title="Pinned">
      <PinIcon className="size-3.5" />
      <span className="sr-only">Pinned</span>
    </span>
  );
}

/** The chat's project (design 04 section 5), linked to the project's page. */
export function ProjectChip({ project }: { project: ChatProject }) {
  const { id, name } = project;
  return (
    <Link
      href={`/projects/${id}`}
      aria-label={`Project: ${name}`}
      className="inline-flex h-6 max-w-40 min-w-0 shrink items-center rounded-full border border-border px-2 text-xs text-muted hover:bg-surface-2 hover:text-text focus-visible:outline-2 focus-visible:outline-ring coarse:h-tap"
    >
      <span className="truncate">{name}</span>
    </Link>
  );
}

export function ConversationHeader(props: HeaderProps) {
  const { title, isArchived, isPinned, project, onRename, onTogglePin, onExport } = props;
  const { onMove, onToggleArchive, onDelete } = props;
  const [isConfirming, setConfirming] = useState(false);
  const [isEditing, setEditing] = useState(false);
  const [isMoving, setMoving] = useState(false);
  const items = [
    {
      label: "Rename",
      onSelect: () => {
        setEditing(true);
      },
    },
    // An archived chat is restored before it can be pinned (design 03).
    ...(isArchived ? [] : [{ label: isPinned ? "Unpin" : "Pin", onSelect: onTogglePin }]),
    {
      label: "Move to project",
      onSelect: () => {
        setMoving(true);
      },
    },
    { label: "Export as Markdown", onSelect: onExport },
    { label: isArchived ? "Restore" : "Archive", onSelect: onToggleArchive },
    {
      label: "Delete",
      isDestructive: true,
      onSelect: () => {
        setConfirming(true);
      },
    },
  ];
  return (
    <header className="flex h-12 items-center gap-2">
      <Link
        href="/chat"
        aria-label="Back to chats"
        className="inline-flex size-[44px] shrink-0 items-center justify-center rounded-md hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring md:hidden"
      >
        ←
      </Link>
      <TitleEditor title={title} isEditing={isEditing} setEditing={setEditing} onSave={onRename} />
      {isPinned ? <PinnedMark /> : null}
      {project === null ? null : <ProjectChip project={project} />}
      <div className="ml-auto flex shrink-0 items-center">
        <DropdownMenu label="Chat actions" items={items} />
      </div>
      {isMoving ? (
        <MoveToProjectDialog
          current={project}
          onClose={() => {
            setMoving(false);
          }}
          onMove={onMove}
        />
      ) : null}
      <ConfirmDialog
        open={isConfirming}
        title="Delete this chat?"
        description="The conversation and its messages are removed for good."
        onClose={() => {
          setConfirming(false);
        }}
        confirmLabel="Delete chat"
        onConfirm={() => {
          setConfirming(false);
          onDelete();
        }}
      />
    </header>
  );
}
