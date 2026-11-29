"use client";
/** Message stream for one conversation (design 04, section 5). Owner text is plain; replies use safe Markdown, never HTML. */
import { useState } from "react";
import { MAX_MESSAGE_LENGTH, type ChatMessageView } from "@/contracts/chat";
import { Banner } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { Textarea } from "@/components/ui/field";
import { MarkdownView } from "./markdown-view";
import type { Phase } from "./run-reply";

function CopyButton({ text }: { text: string }) {
  const toast = useToast();
  const copy = () => {
    navigator.clipboard.writeText(text).then(
      () => {
        toast({ title: "Copied", tone: "success" });
      },
      () => {
        toast({ title: "Could not copy", tone: "danger" });
      },
    );
  };
  return (
    <Button variant="ghost" size="sm" onClick={copy} aria-label="Copy reply">
      Copy
    </Button>
  );
}

function EditForm(props: {
  id: string;
  initial: string;
  onSave: (content: string) => void;
  onCancel: () => void;
}) {
  const { id, initial, onSave, onCancel } = props;
  const [value, setValue] = useState(initial);
  const trimmed = value.trim();
  return (
    <li className="flex flex-col items-end gap-2">
      <Textarea
        id={`edit-${id}`}
        aria-label="Edit message"
        rows={3}
        maxLength={MAX_MESSAGE_LENGTH}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
        }}
        className="w-full max-w-[85%]"
      />
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={trimmed === ""}
          onClick={() => {
            onSave(trimmed);
          }}
        >
          Save and resend
        </Button>
      </div>
    </li>
  );
}

function Bubble(props: {
  message: ChatMessageView;
  canEdit: boolean;
  onEdit: (messageId: string, content: string) => void;
}) {
  const { message, canEdit, onEdit } = props;
  const { id, role, content } = message;
  const isOwner = role === "user";
  const [isEditing, setIsEditing] = useState(false);
  if (isEditing) {
    return (
      <EditForm
        id={id}
        initial={content}
        onCancel={() => {
          setIsEditing(false);
        }}
        onSave={(next) => {
          setIsEditing(false);
          onEdit(id, next);
        }}
      />
    );
  }
  return (
    <li className={isOwner ? "flex justify-end" : "flex flex-col items-start"}>
      <div
        className={[
          "max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2",
          isOwner ? "bg-surface-2" : "",
        ].join(" ")}
      >
        <span className="sr-only">{isOwner ? "You: " : "Sage: "}</span>
        {isOwner ? content : <MarkdownView text={content} />}
      </div>
      {isOwner ? (
        canEdit ? (
          <Button
            variant="ghost"
            size="sm"
            className="self-end"
            onClick={() => {
              setIsEditing(true);
            }}
          >
            Edit
          </Button>
        ) : null
      ) : (
        <CopyButton text={content} />
      )}
    </li>
  );
}

function resetTime(resetAt: string): string {
  return new Date(resetAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function PhaseNotice({ phase, onRetry }: { phase: Phase; onRetry: () => void }) {
  const { kind } = phase;
  if (kind === "streaming") {
    const { text } = phase;
    return (
      <li className="flex justify-start" aria-live="polite">
        <div className="max-w-[85%] whitespace-pre-wrap break-words px-3 py-2">
          {text === "" ? (
            <span className="text-muted">Working…</span>
          ) : (
            <MarkdownView text={text} />
          )}
        </div>
      </li>
    );
  }
  if (kind === "stopped") {
    return <li className="px-3 text-sm text-muted">Stopped</li>;
  }
  if (kind === "reconnecting") {
    return (
      <li className="px-3 text-sm text-muted" aria-live="polite">
        Reconnecting…
      </li>
    );
  }
  if (kind === "failed") {
    const { message } = phase;
    return (
      <li>
        <Banner tone="danger">
          <div className="flex items-center justify-between gap-3">
            <span>{message}</span>
            <Button size="sm" onClick={onRetry}>
              Retry
            </Button>
          </div>
        </Banner>
      </li>
    );
  }
  if (kind === "quota") {
    const { resetAt } = phase;
    return (
      <li>
        <Banner tone="info">
          All models for this task are at today&apos;s limit. Resumes at {resetTime(resetAt)}.
        </Banner>
      </li>
    );
  }
  return null;
}

export function MessageStream(props: {
  messages: ChatMessageView[];
  phase: Phase;
  onRetry: () => void;
  onEdit: (messageId: string, content: string) => void;
}) {
  const { messages, phase, onRetry, onEdit } = props;
  return (
    <ol aria-label="Messages" className="flex flex-col gap-3">
      {messages.map((message) => (
        <Bubble
          key={message.id}
          message={message}
          canEdit={phase.kind !== "streaming"}
          onEdit={onEdit}
        />
      ))}
      <PhaseNotice phase={phase} onRetry={onRetry} />
    </ol>
  );
}
