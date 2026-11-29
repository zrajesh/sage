"use client";
/** Activity screen (design 04, section 17, first slice): the owner's runs, newest first, grouped by day. */
import Link from "next/link";
import { useEffect, useState } from "react";
import type { RunItem } from "@/contracts/activity";
import { StatusPill, type RunStatus } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/controls";
import { EmptyState, Skeleton } from "@/components/ui/surface";
import { fetchRuns } from "./api";

type Filter = "all" | "errors";
const FILTERS = [
  { value: "all", label: "All" },
  { value: "errors", label: "Errors" },
] as const;

const PILL: Record<string, RunStatus> = {
  queued: "running",
  running: "running",
  awaiting_approval: "waiting_approval",
  awaiting_quota: "waiting_quota",
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
};

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function dayGroups(items: RunItem[]): [string, RunItem[]][] {
  const groups = new Map<string, RunItem[]>();
  for (const item of items) {
    const day = dayFormat.format(new Date(item.createdAt));
    groups.set(day, [...(groups.get(day) ?? []), item]);
  }
  return [...groups.entries()];
}

function RunRow({ run }: { run: RunItem }) {
  const { conversationId, status, errorCode, createdAt, inputTokens, outputTokens } = run;
  const tokens = inputTokens + outputTokens;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="font-medium">Chat reply</p>
        <p className="text-sm text-muted">
          {timeFormat.format(new Date(createdAt))}
          {tokens > 0 ? ` · ${tokens.toLocaleString()} tokens` : ""}
          {errorCode === null ? "" : ` · ${errorCode.replaceAll("_", " ")}`}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <StatusPill status={PILL[status] ?? "failed"} />
        {conversationId === null ? null : (
          <Link className="text-sm text-accent underline" href={`/chat/${conversationId}`}>
            Open chat
          </Link>
        )}
      </div>
    </li>
  );
}

export function ActivityScreen() {
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState<RunItem[] | undefined | "loading">("loading");
  const [next, setNext] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    void fetchRuns({ isErrorsOnly: filter === "errors", cursor: null }).then((page) => {
      if (!isCurrent) return;
      const { items: firstItems, nextCursor } = page ?? { items: undefined, nextCursor: null };
      setItems(firstItems);
      setNext(nextCursor);
    });
    return () => {
      isCurrent = false;
    };
  }, [filter]);

  const more = async () => {
    const page = await fetchRuns({ isErrorsOnly: filter === "errors", cursor: next });
    if (page === undefined || items === "loading" || items === undefined) return;
    const { items: added, nextCursor } = page;
    setItems([...items, ...added]);
    setNext(nextCursor);
  };

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
      <h1 className="text-2xl font-semibold">Activity</h1>
      <Tabs
        label="Activity filter"
        options={FILTERS}
        value={filter}
        onChange={(value) => {
          setItems("loading");
          setFilter(value);
        }}
      />
      {items === "loading" ? (
        <Skeleton className="h-16 w-full" />
      ) : items === undefined ? (
        <p role="alert" className="text-danger">
          Could not load activity.
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          title={filter === "errors" ? "No errors" : "Nothing has run yet"}
          description={
            filter === "errors"
              ? "Failed runs appear here."
              : "Replies and background work appear here as they happen."
          }
        />
      ) : (
        <>
          {dayGroups(items).map(([day, runs]) => (
            <section key={day} aria-label={day}>
              <h2 className="mb-1 text-sm font-medium text-muted">{day}</h2>
              <ul>
                {runs.map((run) => (
                  <RunRow key={run.id} run={run} />
                ))}
              </ul>
            </section>
          ))}
          {next === null ? null : (
            <Button variant="secondary" onClick={() => void more()}>
              Load more
            </Button>
          )}
        </>
      )}
    </div>
  );
}
