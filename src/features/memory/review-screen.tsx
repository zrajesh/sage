"use client";
/** Memory review (design 04, section 10): one candidate at a time, accept, edit, reject or skip. */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_MEMORY_LENGTH, type CandidateItem } from "@/contracts/memory";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Card, EmptyState, Kbd, Skeleton } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { decideCandidate, fetchCandidates } from "./api";
import { TRUST_LABELS } from "./trust-labels";

type Queue = CandidateItem[] | undefined | "loading";

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && ["TEXTAREA", "INPUT", "SELECT"].includes(target.tagName);
}

type ReviewKeys = {
  onAccept: () => void;
  onEdit: () => void;
  onReject: () => void;
  onSkip: () => void;
};

/** A, E, R and S act on the current candidate unless the owner is typing. */
function useReviewKeys(handlers: ReviewKeys) {
  const { onAccept, onEdit, onReject, onSkip } = handlers;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { target, metaKey, ctrlKey, altKey, key } = event;
      if (isTypingTarget(target) || metaKey || ctrlKey || altKey) return;
      const actions: Record<string, () => void> = {
        a: onAccept,
        e: onEdit,
        r: onReject,
        s: onSkip,
      };
      actions[key.toLowerCase()]?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [onAccept, onEdit, onReject, onSkip]);
}

function CandidateCard(props: {
  item: CandidateItem;
  isEditing: boolean;
  draft: string;
  onDraft: (value: string) => void;
}) {
  const { item, isEditing, draft, onDraft } = props;
  const { content, current, memoryType, trust, sensitivity } = item;
  return (
    <Card title="Proposed memory" description="Sage only keeps this if you accept it.">
      <div className="flex flex-col gap-3">
        {current === null ? null : (
          <p className="text-sm text-muted">
            <span className="font-medium text-text">Current: </span>
            {current}
          </p>
        )}
        {isEditing ? (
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
        ) : (
          <p className="whitespace-pre-wrap break-words">
            <span className="font-medium">{current === null ? "" : "Proposed: "}</span>
            {content}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Badge>{memoryType}</Badge>
          <Badge tone={trust === "untrusted" ? "warning" : "neutral"}>{TRUST_LABELS[trust]}</Badge>
          {sensitivity === "sensitive" ? <Badge tone="warning">Sensitive</Badge> : null}
        </div>
      </div>
    </Card>
  );
}

function useReviewQueue() {
  const toast = useToast();
  const [queue, setQueue] = useState<Queue>("loading");
  const [isEditing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [isDeciding, setDeciding] = useState(false);
  const decidingRef = useRef(false);

  useEffect(() => {
    void fetchCandidates().then(setQueue);
  }, []);
  const [first] = Array.isArray(queue) ? queue : [];

  const next = useCallback((id: string) => {
    setEditing(false);
    setQueue((list) => (Array.isArray(list) ? list.filter((item) => item.id !== id) : list));
  }, []);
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
    setQueue((list) =>
      Array.isArray(list) && list.length > 1 ? [...list.slice(1), ...list.slice(0, 1)] : list,
    );
  }, []);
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

  return { queue, first, isEditing, isDeciding, draft, setDraft, accept, reject, skip, startEdit };
}

export function ReviewScreen() {
  const { queue, first, isEditing, isDeciding, draft, setDraft, accept, reject, skip, startEdit } =
    useReviewQueue();
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold">Review memories</h1>
        <Link href="/memory" className="text-accent underline-offset-2 hover:underline">
          Back to memory
        </Link>
      </div>
      {queue === "loading" ? (
        <Skeleton className="h-32 w-full" />
      ) : queue === undefined ? (
        <p role="alert" className="text-danger">
          Could not load the review queue.
        </p>
      ) : first === undefined ? (
        <EmptyState title="All caught up" description="Nothing is waiting for your review." />
      ) : (
        <>
          <p className="text-sm text-muted" aria-live="polite">
            {Array.isArray(queue) ? queue.length : 0} waiting
          </p>
          <CandidateCard item={first} isEditing={isEditing} draft={draft} onDraft={setDraft} />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              loading={isDeciding}
              disabled={isEditing && draft.trim() === ""}
              onClick={accept}
            >
              Accept <Kbd>A</Kbd>
            </Button>
            <Button variant="secondary" disabled={isDeciding} onClick={startEdit}>
              Edit <Kbd>E</Kbd>
            </Button>
            <Button variant="secondary" disabled={isDeciding} onClick={reject}>
              Reject <Kbd>R</Kbd>
            </Button>
            <Button variant="ghost" disabled={isDeciding} onClick={skip}>
              Skip <Kbd>S</Kbd>
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
