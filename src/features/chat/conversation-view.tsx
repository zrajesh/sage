"use client";
/** One conversation (design 04, section 5): header, message stream, composer. */
import Link from "next/link";
import { useEffect, useRef } from "react";
import { EmptyState, ErrorBlock, Skeleton } from "@/components/ui/surface";
import type { ConversationDetail } from "@/contracts/chat";
import { Composer } from "./composer";
import { ComposerProjectChip } from "./composer-project";
import { StarterChips } from "./starter-chips";
import { SourceChip } from "@/components/ui/source-chip";
import type { ChatChange } from "./chat-actions";
import { ChatHeader } from "./chat-header";
import { MessageStream, ReplyAnnouncer } from "./message-stream";
import { LinkConfirmProvider } from "./reply-link";
import type { LoadState } from "./conversation-state";
import { useConversation } from "./use-conversation";
import { useChatScroll } from "./chat-scroll";

type Scope = ConversationDetail["document"];

/** "Ask about this" chats name the one document their answers come from. */
function ScopeLine({ scope }: { scope: Scope }) {
  if (scope === null) {
    return null;
  }
  const { id, title } = scope;
  return (
    <p className="-mt-2 flex min-w-0 flex-wrap items-center gap-x-2 text-sm text-muted">
      Answers only from
      <SourceChip kind="document" title={title} href={`/knowledge/${id}`} />
    </p>
  );
}

/** `onPick` is undefined when the chat cannot take a message (archived, or waiting for quota). */
function EmptyChat({
  scope,
  onPick,
}: {
  scope: Scope;
  onPick: ((prompt: string) => void) | undefined;
}) {
  return scope === null ? (
    <EmptyState
      title="What can I help with?"
      description="Ask a question or describe a task."
      action={<StarterChips onPick={onPick} />}
    />
  ) : (
    <EmptyState
      title={`Ask about ${scope.title}`}
      description="Answers come from this document, with citations."
    />
  );
}

function Missing() {
  return (
    <EmptyState
      title="Conversation not found"
      description="It may have been deleted."
      action={
        <Link href="/chat" className="text-accent hover:underline">
          Back to chats
        </Link>
      }
    />
  );
}

/** Loading, not found, or a failed read with its reference and Retry (design 05, data states). */
function NotReady({
  load,
  onRetry,
}: {
  load: Exclude<LoadState, { kind: "ready" }>;
  onRetry: () => void;
}) {
  const { kind } = load;
  if (kind === "loading") return <Skeleton className="h-24 w-full" />;
  if (kind === "missing") return <Missing />;
  const { failure } = load;
  const { requestId } = failure;
  // The header with the chat's title is not there yet; the page keeps its heading.
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
      <h1 className="sr-only">Chat</h1>
      <ErrorBlock message="Could not load this chat." requestId={requestId} onRetry={onRetry} />
    </div>
  );
}

/** A change saved from the list row menu while this chat is open; a new object each time. */
export type OutsideChange = { change: ChatChange };

/** Applies changes made from the list after this chat opened; the one present at mount is old. */
function useOutsideChange(outside: OutsideChange | undefined, apply: (change: ChatChange) => void) {
  const seen = useRef(outside);
  useEffect(() => {
    if (outside === undefined || outside === seen.current) return;
    seen.current = outside;
    apply(outside.change);
  }, [outside, apply]);
}

type Props = { id: string; onChanged: () => void; outside: OutsideChange | undefined };

export function ConversationView({ id, onChanged, outside }: Props) {
  const conversation = useConversation(id);
  const { load, phase, isWaiting, send, edit, retry, stop, apply } = conversation;
  const { moveToBackground, retryLoad } = conversation;
  useOutsideChange(outside, apply);
  const { kind } = load;
  useChatScroll(load, phase);
  const { kind: phaseKind } = phase;
  useEffect(() => {
    // A finished reply changes the list preview and order.
    if (phaseKind !== "streaming") onChanged();
  }, [phaseKind, onChanged]);

  if (kind !== "ready") return <NotReady load={load} onRetry={retryLoad} />;
  const { detail } = load;
  const { isArchived, messages, document: scope, backgroundRun } = detail;

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-4">
      <ChatHeader id={id} detail={detail} onChanged={onChanged} apply={apply} />
      <ScopeLine scope={scope} />
      <LinkConfirmProvider>
        <div className="flex-1">
          <ReplyAnnouncer phase={phase} />
          {messages.length === 0 && phase.kind === "idle" ? (
            <EmptyChat
              scope={scope}
              onPick={isArchived || isWaiting ? undefined : (prompt) => void send(prompt)}
            />
          ) : (
            <MessageStream
              messages={messages}
              phase={phase}
              backgroundRun={backgroundRun}
              onRetry={() => void retry()}
              onBackground={() => moveToBackground()}
              onRunPlan={(messageId) => moveToBackground(messageId)}
              onEdit={(messageId, content) => void edit(messageId, content)}
            />
          )}
        </div>
      </LinkConfirmProvider>
      <Composer
        draftFor={id}
        isStreaming={phase.kind === "streaming"}
        isDisabled={isArchived || isWaiting}
        onSend={(content) => void send(content)}
        onStop={stop}
        context={
          <ComposerProjectChip
            id={id}
            detail={detail}
            isDisabled={isArchived || isWaiting}
            onChange={(change) => {
              apply(change);
              onChanged();
            }}
          />
        }
      />
    </div>
  );
}
