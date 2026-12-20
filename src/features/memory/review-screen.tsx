"use client";
/** Memory review (design 04, section 10): one candidate at a time, accept, edit, reject or skip. */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { MAX_MEMORY_LENGTH, type CandidateItem } from "@/contracts/memory";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Card, EmptyState, Kbd, Skeleton } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { LoadView } from "@/features/shell/load-view";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import { decideCandidate, fetchCandidates } from "./api";
import { SourceExcerpt } from "./memory-source";
import { TRUST_LABELS } from "./trust-labels";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const { tagName, isContentEditable } = target;
  return isContentEditable || ["TEXTAREA", "INPUT", "SELECT"].includes(tagName);
}

type ReviewKeys = {
  onAccept: () => void;
  onEdit: () => void;
  onReject: () => void;
  onSkip: () => void;
};

/**
 * A, E, R and S act on the current candidate unless the owner is typing, an open dialog or sheet
 * owns the keyboard, or the key is the second of "G then …" (go-to keys in the shell).
 */
function useReviewKeys(handlers: ReviewKeys) {
  const { onAccept, onEdit, onReject, onSkip } = handlers;
  useEffect(() => {
    let previousKey = "";
    const onKey = (event: KeyboardEvent) => {
      const { target, metaKey, ctrlKey, altKey, key } = event;
      const lowerKey = key.toLowerCase();
      const isAfterGo = previousKey === "g";
      previousKey = lowerKey;
      if (isTypingTarget(target) || metaKey || ctrlKey || altKey || isAfterGo) return;
      if (document.querySelector("dialog[open]") !== null) return;
      const actions: Record<string, () => void> = {
        a: onAccept,
        e: onEdit,
        r: onReject,
        s: onSkip,
      };
      actions[lowerKey]?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [onAccept, onEdit, onReject, onSkip]);
}

function Proposed(props: {
  content: string;
  isEditing: boolean;
  draft: string;
  onDraft: (value: string) => void;
}) {
  const { content, isEditing, draft, onDraft } = props;
  if (!isEditing) return <p className="whitespace-pre-wrap break-words">{content}</p>;
  return (
    <Field id="candidate-edit" label="Edit the memory">
      <Textarea
        id="candidate-edit"
        rows={3}
        maxLength={MAX_MEMORY_LENGTH}
        value={draft}
        onChange={(event) => {
          onDraft(event.target.value);
        }}
      />
    </Field>
  );
}

/** Current and proposed side by side on wider screens, stacked on phones (design 06 section 5). */
function Comparison({ current, proposed }: { current: string; proposed: ReactNode }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <section
        aria-label="Current memory"
        className="flex flex-col gap-1 rounded-md border border-border p-3"
      >
        <h3 className="text-sm font-medium text-muted">Current</h3>
        <p className="whitespace-pre-wrap break-words text-muted">{current}</p>
      </section>
      <section
        aria-label="Proposed memory"
        className="flex flex-col gap-1 rounded-md border border-accent p-3"
      >
        <h3 className="text-sm font-medium text-accent">Proposed</h3>
        {proposed}
      </section>
    </div>
  );
}

function CandidateCard(props: {
  item: CandidateItem;
  isEditing: boolean;
  draft: string;
  onDraft: (value: string) => void;
}) {
  const { item, isEditing, draft, onDraft } = props;
  const { content, current, memoryType, trust, sensitivity, source } = item;
  const proposed = (
    <Proposed content={content} isEditing={isEditing} draft={draft} onDraft={onDraft} />
  );
  const description =
    current === null
      ? "Sage only keeps this if you accept it."
      : "This would replace what Sage remembers now. Sage only changes it if you accept.";
  return (
    <Card title="Proposed memory" description={description}>
      <div className="flex flex-col gap-3">
        {current === null ? proposed : <Comparison current={current} proposed={proposed} />}
        <div className="flex flex-wrap gap-2">
          <Badge>{memoryType}</Badge>
          <Badge tone={trust === "untrusted" ? "warning" : "neutral"}>{TRUST_LABELS[trust]}</Badge>
          {sensitivity === "sensitive" ? <Badge tone="warning">Sensitive</Badge> : null}
        </div>
        {source === null ? null : (
          <section aria-label="Source" className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">Source</h3>
            <SourceExcerpt source={source} />
          </section>
        )}
      </div>
    </Card>
  );
}

function useReviewQueue() {
  const toast = useToast();
  const { view: queue, reload, update } = useLoad(fetchCandidates);
  const [isEditing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [isDeciding, setDeciding] = useState(false);
  const decidingRef = useRef(false);

  const [first] = loadedValue(queue) ?? [];

  const next = useCallback(
    (id: string) => {
      setEditing(false);
      update((list) => list.filter((item) => item.id !== id));
    },
    [update],
  );
  const decide = useCallback(
    async (decision: "accept" | "reject", edited?: string) => {
      if (first === undefined || decidingRef.current) return;
      const { id } = first;
      decidingRef.current = true;
      setDeciding(true);
      const isDone = await decideCandidate(
        edited === undefined ? { id, decision } : { id, decision, content: edited },
      );
      decidingRef.current = false;
      setDeciding(false);
      if (isDone) next(id);
      else toast({ tone: "danger", title: "Could not save your decision" });
    },
    [first, next, toast],
  );
  const skip = useCallback(() => {
    if (decidingRef.current) return;
    setEditing(false);
    update((list) => (list.length > 1 ? [...list.slice(1), ...list.slice(0, 1)] : list));
  }, [update]);
  const startEdit = useCallback(() => {
    if (first === undefined || decidingRef.current) return;
    if (!isEditing) {
      setDraft(first.content);
      setEditing(true);
    }
    requestAnimationFrame(() => {
      document.getElementById("candidate-edit")?.focus();
    });
  }, [first, isEditing]);

  const editedText = isEditing ? draft.trim() : undefined;
  const accept = useCallback(() => void decide("accept", editedText), [decide, editedText]);
  const reject = useCallback(() => void decide("reject"), [decide]);
  useReviewKeys({
    onAccept: accept,
    onEdit: startEdit,
    onReject: reject,
    onSkip: skip,
  });

  const controls = { accept, reject, skip, startEdit };
  return { queue, reload, first, isEditing, isDeciding, draft, setDraft, controls };
}

type ActionsProps = {
  isDeciding: boolean;
  canAccept: boolean;
  onAccept: () => void;
  onEdit: () => void;
  onReject: () => void;
  onSkip: () => void;
};

/**
 * One row of actions with shortcut hints on wider screens. On phones Edit and Skip stay under the
 * card and large Accept and Reject buttons sit in a bar that docks onto the bottom navigation; its
 * bottom padding clears the raised capture button (design 06).
 */
function ReviewActions(props: ActionsProps) {
  const { isDeciding, canAccept, onAccept, onEdit, onReject, onSkip } = props;
  const wide = "max-sm:hidden";
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          className={wide}
          loading={isDeciding}
          disabled={!canAccept}
          onClick={onAccept}
        >
          Accept <Kbd>A</Kbd>
        </Button>
        <Button variant="secondary" disabled={isDeciding} onClick={onEdit}>
          Edit <Kbd>E</Kbd>
        </Button>
        <Button variant="secondary" className={wide} disabled={isDeciding} onClick={onReject}>
          Reject <Kbd>R</Kbd>
        </Button>
        <Button variant="ghost" disabled={isDeciding} onClick={onSkip}>
          Skip <Kbd>S</Kbd>
        </Button>
      </div>
      <div
        role="group"
        aria-label="Decide"
        className="fixed inset-x-0 bottom-[calc(var(--spacing)*10+env(safe-area-inset-bottom))] flex gap-3 border-t border-border bg-bg px-4 pt-3 pb-7 sm:hidden"
      >
        <Button
          variant="secondary"
          size="lg"
          className="flex-1 justify-center"
          disabled={isDeciding}
          onClick={onReject}
        >
          Reject
        </Button>
        <Button
          variant="primary"
          size="lg"
          className="flex-1 justify-center"
          loading={isDeciding}
          disabled={!canAccept}
          onClick={onAccept}
        >
          Accept
        </Button>
      </div>
    </>
  );
}

export function ReviewScreen() {
  const { queue, reload, first, isEditing, isDeciding, draft, setDraft, controls } =
    useReviewQueue();
  const { accept, reject, skip, startEdit } = controls;
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 max-sm:pb-20">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold">Review memories</h1>
        <Link
          href="/memory"
          className="inline-flex items-center text-accent underline-offset-2 hover:underline coarse:min-h-tap"
        >
          Back to memory
        </Link>
      </div>
      <LoadView
        view={queue}
        what="the review queue"
        onRetry={() => void reload()}
        placeholder={<Skeleton className="h-32 w-full" />}
      >
        {(list) =>
          first === undefined ? (
            <EmptyState title="All caught up" description="Nothing is waiting for your review." />
          ) : (
            <>
              <p className="text-sm text-muted" aria-live="polite">
                {list.length} waiting
              </p>
              <CandidateCard item={first} isEditing={isEditing} draft={draft} onDraft={setDraft} />
              <ReviewActions
                isDeciding={isDeciding}
                canAccept={!(isEditing && draft.trim() === "")}
                onAccept={accept}
                onEdit={startEdit}
                onReject={reject}
                onSkip={skip}
              />
            </>
          )
        }
      </LoadView>
    </div>
  );
}
