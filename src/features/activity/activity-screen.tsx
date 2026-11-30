"use client";
/**
 * Activity screen (design 04, section 17): the owner's runs, newest first, grouped by day, with
 * tabs for agent runs, tool calls, workflows, approvals and errors, and status, source and date
 * filters. Each row opens its run detail.
 * Public: ActivityScreen.
 */
import Link from "next/link";
import { useCallback, useState } from "react";
import type { RunItem } from "@/contracts/activity";
import { StatusPill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/controls";
import { EmptyState, ErrorBlock } from "@/components/ui/surface";
import type { LoadFailure } from "@/features/shell/load-result";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { ActivityFilterBar, activeFilterCount } from "./activity-filters";
import {
  NO_RUN_FILTERS,
  fetchRuns,
  type ActivityFilter,
  type RunFilters,
  type RunPage,
} from "./api";
import { ApprovalHistory } from "./approval-history";
import { runError, runTitle } from "./run-format";
import { runPill } from "./run-status";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "agent", label: "Agent runs" },
  { value: "tools", label: "Tool calls" },
  { value: "workflows", label: "Workflows" },
  { value: "approvals", label: "Approvals" },
  { value: "errors", label: "Errors" },
] as const;

type RunTab = Exclude<ActivityFilter, "approvals">;

const EMPTY: Record<RunTab, { title: string; description: string }> = {
  all: {
    title: "Nothing has run yet",
    description: "Replies and background work appear here as they happen.",
  },
  agent: { title: "No agent runs yet", description: "Every chat reply is recorded as a run." },
  tools: {
    title: "No tool calls yet",
    description: "Runs that used a tool, such as creating a task, appear here.",
  },
  workflows: {
    title: "No background work yet",
    description: "Scheduled and automated work appears here once it runs.",
  },
  errors: { title: "No errors", description: "Failed runs appear here." },
};

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function dayGroups(items: readonly RunItem[]): [string, RunItem[]][] {
  const groups = new Map<string, RunItem[]>();
  for (const item of items) {
    const day = dayFormat.format(new Date(item.createdAt));
    groups.set(day, [...(groups.get(day) ?? []), item]);
  }
  return [...groups.entries()];
}

function RunRow({ run }: { run: RunItem }) {
  const { id, driver, conversationId, status, errorCode, createdAt } = run;
  const { inputTokens, outputTokens, stepCount } = run;
  const tokens = inputTokens + outputTokens;
  const meta = [
    timeFormat.format(new Date(createdAt)),
    stepCount === 1 ? "1 step" : `${stepCount} steps`,
    tokens > 0 ? `${tokens.toLocaleString()} tokens` : null,
    errorCode === null ? null : runError(errorCode).category + " error",
  ].filter((part) => part !== null);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0">
        <Link
          href={`/activity/runs/${id}`}
          className="font-medium hover:underline [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:items-center"
        >
          {runTitle(driver)}
        </Link>
        <p className="text-sm text-muted">{meta.join(" · ")}</p>
      </div>
      <div className="flex items-center gap-3">
        <StatusPill status={runPill(status)} />
        {conversationId === null ? null : (
          <Link className="text-sm text-accent underline" href={`/chat/${conversationId}`}>
            Open chat
          </Link>
        )}
      </div>
    </li>
  );
}

function RunList({ filter, filters }: { filter: RunTab; filters: RunFilters }) {
  const load = useCallback(
    async () => await fetchRuns({ filter, filters, cursor: null }),
    [filter, filters],
  );
  const { view, reload, update } = useLoad<RunPage>(load);
  const [moreFailure, setMoreFailure] = useState<LoadFailure | null>(null);
  const [isLoadingMore, setLoadingMore] = useState(false);
  const more = async (cursor: string) => {
    setLoadingMore(true);
    const result = await fetchRuns({ filter, filters, cursor });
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
  const isFiltered = activeFilterCount(filters) > 0;
  const { title, description } = isFiltered
    ? { title: "No matching runs", description: "Change or clear the filters to see more." }
    : EMPTY[filter];
  return (
    <LoadView view={view} what="activity" onRetry={() => void reload()}>
      {({ items, nextCursor }) =>
        items.length === 0 ? (
          <EmptyState title={title} description={description} />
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
            {moreFailure !== null && nextCursor !== null ? (
              <ErrorBlock
                message="Could not load more activity."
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

export function ActivityScreen() {
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [filters, setFilters] = useState<RunFilters>(NO_RUN_FILTERS);
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
      <h1 className="text-2xl font-semibold">Activity</h1>
      <Tabs label="Activity filter" options={FILTERS} value={filter} onChange={setFilter} />
      {/* A new list per tab, so paging and load state never leak between tabs. */}
      {filter === "approvals" ? (
        <ApprovalHistory />
      ) : (
        <>
          <ActivityFilterBar value={filters} onChange={setFilters} />
          <RunList key={filter} filter={filter} filters={filters} />
        </>
      )}
    </div>
  );
}
