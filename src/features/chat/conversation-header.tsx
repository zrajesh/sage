"use client";
/** Conversation header: inline rename, archive or restore, and delete with confirmation. */
import Link from "next/link";
import { useEffect, useState, type SyntheticEvent } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { TextInput } from "@/components/ui/field";

function TitleEditor(props: { title: string; onSave: (title: string) => void }) {
  const { title, onSave } = props;
  const [isEditing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  useEffect(() => {
    if (isEditing) document.getElementById("conversation-title")?.focus();
  }, [isEditing]);
  if (!isEditing) {
    return (
      <h1 className="min-w-0 truncate">
        <button
          type="button"
          aria-label={`Rename conversation: ${title}`}
          onClick={() => {
            setDraft(title);
            setEditing(true);
          }}
          className="min-w-0 truncate rounded-sm px-1 text-left text-lg font-semibold hover:bg-surface-2"
        >
          {title}
        </button>
      </h1>
    );
  }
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
  onRename: (title: string) => void;
  onToggleArchive: () => void;
  onDelete: () => void;
};

export function ConversationHeader(props: HeaderProps) {
  const { title, isArchived, onRename, onToggleArchive, onDelete } = props;
  const [isConfirming, setConfirming] = useState(false);
  return (
    <header className="flex h-12 items-center gap-2">
      <Link
        href="/chat"
        aria-label="Back to chats"
        className="inline-flex size-[44px] shrink-0 items-center justify-center rounded-md hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring md:hidden"
      >
        ←
      </Link>
      <TitleEditor title={title} onSave={onRename} />
      <div className="ml-auto flex gap-1">
        <Button size="sm" variant="ghost" onClick={onToggleArchive}>
          {isArchived ? "Restore" : "Archive"}
        </Button>
        <Button
          size="sm"
          variant="destructive-ghost"
          onClick={() => {
            setConfirming(true);
          }}
        >
          Delete
        </Button>
      </div>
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
