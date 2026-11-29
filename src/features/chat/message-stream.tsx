"use client";
/** Message stream for one conversation (design 04, section 5). Owner text is plain; replies use safe Markdown, never HTML. */
import type { ChatMessageView } from "@/contracts/chat";
import { Banner } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { MarkdownView } from "./markdown-view";
import type { Phase } from "./run-reply";

function Bubble({ message }: { message: ChatMessageView }) {
  const { role, content } = message;
  const isOwner = role === "user";
  return (
    <li className={isOwner ? "flex justify-end" : "flex justify-start"}>
      <div
        className={[
          "max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2",
          isOwner ? "bg-surface-2" : "",
        ].join(" ")}
      >
        <span className="sr-only">{isOwner ? "You: " : "Sage: "}</span>
        {isOwner ? content : <MarkdownView text={content} />}
      </div>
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
}) {
  const { messages, phase, onRetry } = props;
  return (
    <ol aria-label="Messages" className="flex flex-col gap-3">
      {messages.map((message) => (
        <Bubble key={message.id} message={message} />
      ))}
      <PhaseNotice phase={phase} onRetry={onRetry} />
    </ol>
  );
}
