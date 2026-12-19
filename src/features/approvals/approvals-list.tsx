"use client";
/**
 * Approvals list for the approvals sheet: loads pending requests, shows each as an approval card
 * and records the decision. The server only lists unexpired requests; a decision on one that has
 * expired meanwhile is refused and the list reloads. Public: ApprovalsList, ApprovalRow.
 */
import { useCallback, useEffect, useState } from "react";
import type { ApprovalItem } from "@/contracts/approvals";
import { ApprovalCard } from "@/components/ui/approval-card";
import { Banner, EmptyState, Skeleton } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { useHydrated } from "@/features/shell/use-hydrated";
import { fetchPendingApprovals, sendDecision, type Decision } from "./api";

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
  onDecide: (id: string, decision: Decision) => void;
  isCompact?: boolean;
};

/** One pending request as an approval card; compact on Home (design 04, section 3). */
export function ApprovalRow({ item, onDecide, isCompact = false }: RowProps) {
  const { id, action, requester, risk, input, expiresAt, untrustedSources, flaggedSources } = item;
  const { label, href } = requester;
  // The time follows the browser's time zone and locale, so it appears once the page is interactive.
  const isHydrated = useHydrated();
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
      onApprove={() => {
        onDecide(id, "approved");
      }}
      onReject={() => {
        onDecide(id, "rejected");
      }}
    />
  );
}

export function ApprovalsList() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const toast = useToast();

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

  const decide = async (id: string, decision: Decision) => {
    const isDone = await sendDecision(id, decision);
    if (isDone) {
      toast({ tone: "success", title: decision === "approved" ? "Approved" : "Rejected" });
    } else {
      toast({ tone: "danger", title: "That request is no longer available" });
    }
    await reload();
  };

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
        <ApprovalRow
          key={item.id}
          item={item}
          onDecide={(id, decision) => void decide(id, decision)}
        />
      ))}
    </div>
  );
}
