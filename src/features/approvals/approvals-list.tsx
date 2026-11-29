"use client";
/**
 * Approvals list for the approvals sheet: loads pending requests, shows each as an approval card
 * and records the decision. The server only lists unexpired requests; a decision on one that has
 * expired meanwhile is refused and the list reloads. Public: ApprovalsList.
 */
import { useCallback, useEffect, useState } from "react";
import { approvalListSchema, type ApprovalItem } from "@/contracts/approvals";
import { ApprovalCard } from "@/components/ui/approval-card";
import { Banner, EmptyState, Skeleton } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/features/shell/api-fetch";

type Decision = "approved" | "rejected";
type LoadState =
  { kind: "loading" } | { kind: "failed" } | { kind: "ready"; items: ApprovalItem[] };

async function fetchApprovals(): Promise<LoadState> {
  const response = await apiFetch("/api/v1/approvals", { cache: "no-store" }).catch(
    () => undefined,
  );
  if (response?.ok !== true) {
    return { kind: "failed" };
  }
  const { success, data } = approvalListSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? { kind: "ready", items: data.items } : { kind: "failed" };
}

async function sendDecision(id: string, decision: Decision): Promise<boolean> {
  const response = await apiFetch(`/api/v1/approvals/${id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ decision }),
  }).catch(() => undefined);
  return response?.ok === true;
}

type RowProps = { item: ApprovalItem; onDecide: (id: string, decision: Decision) => void };

function ApprovalRow({ item, onDecide }: RowProps) {
  const { id, toolId, target, risk, input, expiresAt } = item;
  return (
    <ApprovalCard
      actionSentence={`Run ${toolId} on ${target}`}
      risk={risk}
      input={input}
      expiresAt={new Date(expiresAt).toLocaleTimeString()}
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
