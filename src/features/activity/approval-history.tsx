"use client";
/**
 * Approvals tab of Activity (design 04 section 17): every approval request newest first, each
 * opening the run that asked for it. Targets are personal and stay in run detail behind Show.
 * Public: ApprovalHistory.
 */
import Link from "next/link";
import { useCallback, useState } from "react";
import type { ApprovalHistoryItem } from "@/contracts/approvals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorBlock } from "@/components/ui/surface";
import type { LoadFailure } from "@/features/shell/load-result";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { approvalStatusBadge, riskTone } from "./approval-badges";
import { fetchApprovalHistory, type ApprovalHistoryPage } from "./api";

const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function HistoryRow({ item }: { item: ApprovalHistoryItem }) {
  const { runId, toolId, risk, status, createdAt } = item;
  const { label, tone } = approvalStatusBadge(status);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="break-words font-mono text-sm">{toolId}</p>
        <p className="text-sm text-muted">Asked {timeFormat.format(new Date(createdAt))}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={riskTone(risk)}>{risk} risk</Badge>
        <Badge tone={tone}>{label}</Badge>
        <Link
          className="text-sm text-accent underline [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:items-center"
          href={`/activity/runs/${runId}`}
        >
          Open run
        </Link>
      </div>
    </li>
  );
}

export function ApprovalHistory() {
  const load = useCallback(async () => await fetchApprovalHistory(null), []);
  const { view, reload, update } = useLoad<ApprovalHistoryPage>(load);
  const [moreFailure, setMoreFailure] = useState<LoadFailure | null>(null);
  const [isLoadingMore, setLoadingMore] = useState(false);
  const more = async (cursor: string) => {
    setLoadingMore(true);
    const result = await fetchApprovalHistory(cursor);
    setLoadingMore(false);
    if (result.kind !== "loaded") {
      setMoreFailure(result);
      return;
    }
    setMoreFailure(null);
    const { value } = result;
    const { items: added, nextCursor } = value;
    update(({ items }) => ({ items: [...items, ...added], nextCursor }));
  };
  return (
    <LoadView view={view} what="approvals" onRetry={() => void reload()}>
      {({ items, nextCursor }) =>
        items.length === 0 ? (
          <EmptyState
            title="No approvals yet"
            description="When Sage asks before acting, the request and your answer appear here."
          />
        ) : (
          <>
            <ul aria-label="Approval requests">
              {items.map((item) => (
                <HistoryRow key={item.id} item={item} />
              ))}
            </ul>
            {moreFailure !== null && nextCursor !== null ? (
              <ErrorBlock
                message="Could not load more approvals."
                requestId={moreFailure.requestId}
                onRetry={() => void more(nextCursor)}
              />
            ) : null}
            {nextCursor === null ? null : (
              <Button
                variant="secondary"
                loading={isLoadingMore}
                onClick={() => void more(nextCursor)}
              >
                Load more
              </Button>
            )}
          </>
        )
      }
    </LoadView>
  );
}
