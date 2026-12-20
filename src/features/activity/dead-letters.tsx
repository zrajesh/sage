"use client";
/**
 * Dead-letter list on the Errors tab of Activity (design 04 section 17, ADR-040): background work
 * that stopped after its retries ran out, each with Retry. Shows nothing when the list is empty, so
 * the runs below keep their own empty state.
 * Public: DeadLetters.
 */
import { useState } from "react";
import { WORKFLOW_KIND_LABELS, type DeadLetter } from "@/contracts/workflows";
import { Button } from "@/components/ui/button";
import { Card, ErrorBlock } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { useLoad } from "@/features/shell/use-load";
import { fetchDeadLetters, retryDeadLetter } from "./api";

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const REASONS: Record<string, string> = {
  retries_exhausted: "Failed after every retry",
  lease_expired: "Stopped part way and could not finish",
  invalid_input: "Its input could not be read",
};

function DeadLetterRow(props: { item: DeadLetter; onRetried: (id: string) => void }) {
  const { item, onRetried } = props;
  const { id, kind, attempts, errorCode, failedAt } = item;
  const toast = useToast();
  const [isRetrying, setIsRetrying] = useState(false);
  const reason = REASONS[errorCode ?? ""] ?? "Failed";
  const retry = async () => {
    setIsRetrying(true);
    const result = await retryDeadLetter(id);
    setIsRetrying(false);
    if (result === "queued") {
      toast({ title: "Queued again", tone: "success" });
      onRetried(id);
    } else if (result === "ended") {
      toast({
        title: "This can no longer run again",
        description: "Its run ended another way or a newer run took its place.",
        tone: "danger",
      });
    } else {
      toast({ title: "Could not retry. Try again.", tone: "danger" });
    }
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="font-medium">{WORKFLOW_KIND_LABELS[kind]}</p>
        <p className="text-sm text-muted">
          {reason} · {attempts === 1 ? "1 attempt" : `${attempts} attempts`} ·{" "}
          <span className="whitespace-nowrap">{timeFormat.format(new Date(failedAt))}</span>
        </p>
      </div>
      <Button variant="secondary" size="sm" loading={isRetrying} onClick={() => void retry()}>
        Retry
      </Button>
    </li>
  );
}

export function DeadLetters() {
  const { view, reload, update } = useLoad(fetchDeadLetters);
  const remove = (id: string) => {
    update(({ items }) => ({ items: items.filter((item) => item.id !== id) }));
  };
  if (view.kind === "loading") return null;
  if (view.kind === "failed") {
    const { failure } = view;
    const { requestId } = failure;
    return (
      <ErrorBlock
        message="Could not load stopped background work."
        requestId={requestId}
        onRetry={() => void reload()}
      />
    );
  }
  const { value } = view;
  const { items } = value;
  if (items.length === 0) return null;
  return (
    <Card
      title="Background work that stopped"
      description="Retry queues it again with fresh attempts."
    >
      <ul aria-label="Stopped background work">
        {items.map((item) => (
          <DeadLetterRow key={item.id} item={item} onRetried={remove} />
        ))}
      </ul>
    </Card>
  );
}
