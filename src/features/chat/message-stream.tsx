"use client";
/** Message stream for one conversation (design 04, section 5). Owner text is plain; replies use safe Markdown, never HTML. */
import { useState } from "react";
import {
  MAX_MESSAGE_LENGTH,
  type ChatBackgroundRun,
  type ChatMessageView,
  type Citation,
} from "@/contracts/chat";
import { SourceChip } from "@/components/ui/source-chip";
import { Banner } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { Textarea } from "@/components/ui/field";
import { BackgroundRunNotice, isBackgroundActive, QuotaNotice } from "./background-notice";
import { MarkdownView } from "./markdown-view";
import { ChatApprovals } from "./chat-approval";
import { PlanCard } from "./plan-card";
import { ToolBlocks } from "./tool-block";
import { replyUsageText } from "./reply-usage";
import type { Phase } from "./run-reply";
import { replyAnnouncement } from "./reply-announcement";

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

const citeAnchor = (messageId: string, number: number): string => `cite-${messageId}-${number}`;

/** Source chips under a reply (design 02, Citation): each opens the cited passage. */
function SourceList({ messageId, citations }: { messageId: string; citations: Citation[] }) {
  if (citations.length === 0) {
    return null;
  }
  return (
    <div className="mt-1 max-w-[85%] px-3">
      <ul aria-label="Sources" className="flex flex-wrap gap-x-2 gap-y-1">
        {citations.map(({ number, chunkId, documentId, title, page }) => (
          <li key={number} className="min-w-0 max-w-full">
            <SourceChip
              id={citeAnchor(messageId, number)}
              kind="document"
              number={number}
              title={title}
              href={`/knowledge/${documentId}#passage-${chunkId}`}
              {...(page === null ? {} : { detail: `p. ${page}` })}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReplyText({ id, content, citations }: ChatMessageView) {
  const cited = new Set(citations.map(({ number }) => number));
  return (
    <MarkdownView
      text={content}
      cite={(number) => (cited.has(number) ? `#${citeAnchor(id, number)}` : undefined)}
    />
  );
}

function Bubble(props: {
  message: ChatMessageView;
  canEdit: boolean;
  onEdit: (messageId: string, content: string) => void;
  /** Only on the latest reply, while nothing else answers the chat (ADR-104). */
  onRunPlan?: () => Promise<boolean>;
}) {
  const { message, canEdit, onEdit, onRunPlan } = props;
  const { id, role, content, citations, tools, plan, usage } = message;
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
      {isOwner || plan === null ? null : <PlanCard plan={plan} onRun={onRunPlan} />}
      {isOwner ? null : <ToolBlocks blocks={tools} />}
      {isOwner ? null : <ChatApprovals blocks={tools} />}
      <div
        className={[
          "max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2",
          isOwner ? "bg-surface-2" : "",
        ].join(" ")}
      >
        <span className="sr-only">{isOwner ? "You: " : "Sage: "}</span>
        {isOwner ? content : <ReplyText {...message} />}
      </div>
      {isOwner ? null : <SourceList messageId={id} citations={citations} />}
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
        <div className="flex max-w-[85%] flex-wrap items-center gap-x-2">
          <CopyButton text={content} />
          {usage === null ? null : (
            <p className="px-3 text-xs text-muted" data-testid="reply-usage">
              <span className="sr-only">Answered by </span>
              {replyUsageText(usage)}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function PhaseNotice(props: {
  phase: Phase;
  onRetry: () => void;
  onBackground: () => Promise<boolean>;
}) {
  const { phase, onRetry, onBackground } = props;
  const { kind } = phase;
  if (kind === "streaming") {
    const { text } = phase;
    return (
      <li className="flex justify-start">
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
    return <li className="px-3 text-sm text-muted">Reconnecting…</li>;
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
        <QuotaNotice resetAt={resetAt} onBackground={onBackground} />
      </li>
    );
  }
  return null;
}

/**
 * The chat's one polite live region, mounted before any reply starts so screen readers hear
 * "Sage is replying" and "Reply complete" instead of every streamed word (design 05, section 7).
 */
export function ReplyAnnouncer({ phase }: { phase: Phase }) {
  const { kind } = phase;
  const [previous, setPrevious] = useState(kind);
  const [text, setText] = useState("");
  if (previous !== kind) {
    // Derived from the phase change during render, so the region never lags a frame behind.
    setPrevious(kind);
    const next = replyAnnouncement(previous, kind);
    if (next !== null) setText(next);
  }
  return (
    <p role="status" aria-live="polite" className="sr-only" data-testid="reply-announcer">
      {text}
    </p>
  );
}

export function MessageStream(props: {
  messages: ChatMessageView[];
  phase: Phase;
  backgroundRun: ChatBackgroundRun | null;
  onRetry: () => void;
  onBackground: () => Promise<boolean>;
  onEdit: (messageId: string, content: string) => void;
  onRunPlan: (messageId: string) => Promise<boolean>;
}) {
  const { messages, phase, backgroundRun, onRetry, onBackground, onEdit, onRunPlan } = props;
  const isFree = phase.kind === "idle" && !isBackgroundActive(backgroundRun);
  const lastId = messages.at(-1)?.id;
  return (
    <ol aria-label="Messages" className="flex flex-col gap-3">
      {messages.map((message) => (
        <Bubble
          key={message.id}
          message={message}
          canEdit={phase.kind !== "streaming" && !isBackgroundActive(backgroundRun)}
          onEdit={onEdit}
          {...(isFree && message.id === lastId ? { onRunPlan: () => onRunPlan(message.id) } : {})}
        />
      ))}
      <PhaseNotice phase={phase} onRetry={onRetry} onBackground={onBackground} />
      {backgroundRun === null || phase.kind !== "idle" ? null : (
        <li>
          <BackgroundRunNotice run={backgroundRun} />
        </li>
      )}
    </ol>
  );
}
