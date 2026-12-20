"use client";
/** One conversation (design 04, section 5): header, message stream, composer. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorBlock, Skeleton } from "@/components/ui/surface";
import { useOverlays } from "@/features/shell/overlay-context";
import { useToast } from "@/components/ui/toast";
import type { ConversationDetail } from "@/contracts/chat";
import { deleteConversation, patchConversation } from "./api";
import { Composer } from "./composer";
import { SourceChip } from "@/components/ui/source-chip";
import { ConversationHeader } from "./conversation-header";
import { MessageStream, ReplyAnnouncer } from "./message-stream";
import { LinkConfirmProvider } from "./reply-link";
import type { LoadState } from "./conversation-state";
import { useConversation } from "./use-conversation";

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

/** Starters for an empty chat; "Research…" opens the research start dialog (design 04, 13). */
function StarterChips() {
  const { show } = useOverlays();
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button size="sm" onClick={show("research")}>
        Research…
      </Button>
    </div>
  );
}

function EmptyChat({ scope }: { scope: Scope }) {
  return scope === null ? (
    <EmptyState
      title="What can I help with?"
      description="Ask a question or describe a task."
      action={<StarterChips />}
    />
  ) : (
    <EmptyState
      title={`Ask about ${scope.title}`}
      description="Answers come from this document, with citations."
    />
  );
}

function useBottomScroll(dependency: unknown) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [dependency]);
  return endRef;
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

export function ConversationView({ id, onChanged }: { id: string; onChanged: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const conversation = useConversation(id);
  const { load, phase, isWaiting, send, edit, retry, stop, rename, setArchived } = conversation;
  const { moveToBackground, retryLoad } = conversation;
  const endRef = useBottomScroll(phase);
  const { kind } = load;
  const { kind: phaseKind } = phase;
  useEffect(() => {
    // A finished reply changes the list preview and order.
    if (phaseKind !== "streaming") onChanged();
  }, [phaseKind, onChanged]);

  if (kind !== "ready") return <NotReady load={load} onRetry={retryLoad} />;
  const { title, isArchived, messages, document: scope, backgroundRun } = load.detail;

  const fail = (message: string) => {
    toast({ tone: "danger", title: message });
  };
  const onRename = async (next: string) => {
    if (await patchConversation(id, { title: next })) {
      rename(next);
      onChanged();
    } else {
      fail("Could not rename the chat");
    }
  };
  const onToggleArchive = async () => {
    if (await patchConversation(id, { isArchived: !isArchived })) {
      setArchived(!isArchived);
      onChanged();
    } else {
      fail("Could not update the chat");
    }
  };
  const onDelete = async () => {
    if (await deleteConversation(id)) {
      onChanged();
      router.push("/chat");
    } else {
      fail("Could not delete the chat");
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-4">
      <ConversationHeader
        title={title}
        isArchived={isArchived}
        onRename={(next) => void onRename(next)}
        onToggleArchive={() => void onToggleArchive()}
        onDelete={() => void onDelete()}
      />
      <ScopeLine scope={scope} />
      <LinkConfirmProvider>
        <div className="flex-1">
          <ReplyAnnouncer phase={phase} />
          {messages.length === 0 && phase.kind === "idle" ? (
            <EmptyChat scope={scope} />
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
          <div ref={endRef} />
        </div>
      </LinkConfirmProvider>
      <Composer
        draftFor={id}
        isStreaming={phase.kind === "streaming"}
        isDisabled={isArchived || isWaiting}
        onSend={(content) => void send(content)}
        onStop={stop}
      />
    </div>
  );
}
