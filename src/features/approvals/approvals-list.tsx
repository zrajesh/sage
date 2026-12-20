"use client";
/**
 * Approvals list for the approvals sheet: loads pending requests, shows each as an approval card
 * and records the decision. The server only lists unexpired requests; a decision on one that has
 * expired meanwhile is refused and the list reloads. A decision that could not be sent leaves the
 * card as it was, so the owner can try again. Public: ApprovalsList, ApprovalRow.
 */
import { useCallback, useEffect, useState } from "react";
import type { ApprovalItem } from "@/contracts/approvals";
import { ApprovalCard } from "@/components/ui/approval-card";
import { Banner, EmptyState, Skeleton } from "@/components/ui/surface";
import { useHydrated } from "@/features/shell/use-hydrated";
import { fetchPendingApprovals } from "./api";
import { useDecision } from "./use-decision";

type LoadState =
  { kind: "loading" } | { kind: "failed" } | { kind: "ready"; items: ApprovalItem[] };

async function fetchApprovals(): Promise<LoadState> {
  const result = await fetchPendingApprovals();
  if (result.kind !== "loaded") return { kind: "failed" };
  const { value } = result;
  return { kind: "ready", items: value };
}

type RowProps = {
  item: ApprovalItem;
  /** Runs once a decision is recorded or the request is gone (reload the list); the pressed button stays busy until it settles. */
  onAnswered: () => Promise<void>;
  isCompact?: boolean;
};

/** One pending request as an approval card; compact on Home (design 04, section 3). */
export function ApprovalRow({ item, onAnswered, isCompact = false }: RowProps) {
  const { id, action, requester, risk, input, expiresAt, untrustedSources, flaggedSources } = item;
  const { label, href } = requester;
  // The time follows the browser's time zone and locale, so it appears once the page is interactive.
  const isHydrated = useHydrated();
  const { pending, decide } = useDecision(id, onAnswered);
  return (
    <ApprovalCard
      isCompact={isCompact}
      actionSentence={action}
      requester={{ label, href }}
      risk={risk}
      input={input}
      untrustedSources={untrustedSources}
      flaggedSources={flaggedSources}
      expiresAt={isHydrated ? new Date(expiresAt).toLocaleTimeString() : "soon"}
      isExpired={false}
      pending={pending}
      onApprove={() => {
        decide("approved");
      }}
      onReject={() => {
        decide("rejected");
      }}
    />
  );
}

export function ApprovalsList() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  const reload = useCallback(async () => {
    setState(await fetchApprovals());
  }, []);

  useEffect(() => {
    let isCurrent = true;
    void fetchApprovals().then((next) => {
      if (isCurrent) setState(next);
    });
    return () => {
      isCurrent = false;
    };
  }, []);

  if (state.kind === "loading") {
    return <Skeleton className="h-40 w-full" />;
  }
  if (state.kind === "failed") {
    return <Banner tone="danger">Approvals could not be loaded. Try again shortly.</Banner>;
  }
  const { items } = state;
  if (items.length === 0) {
    return (
      <EmptyState
        title="Nothing waiting for you"
        description="Requests that need your approval will appear here."
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {items.map((item) => (
        <ApprovalRow key={item.id} item={item} onAnswered={reload} />
      ))}
    </div>
  );
}
