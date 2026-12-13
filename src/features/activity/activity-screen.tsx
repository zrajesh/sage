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
import { LoadView } from "@/features/shell/load-view";
import { usePagedLoad } from "@/features/shell/use-paged-load";
import { ActivityFilterBar, activeFilterCount } from "./activity-filters";
import {
  NO_RUN_FILTERS,
  fetchRuns,
  type ActivityFilter,
  type RunFilters,
  type RunPage,
} from "./api";
import { ApprovalHistory } from "./approval-history";
import { DeadLetters } from "./dead-letters";
import { runCodeNote, runTitle } from "./run-format";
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
  errors: { title: "No failed runs", description: "Failed runs appear here." },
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
  const { id, driver, conversationId, status, errorCode, createdAt, profile, parentRunId } = run;
  const { inputTokens, outputTokens, stepCount } = run;
  const tokens = inputTokens + outputTokens;
  const meta = [
    timeFormat.format(new Date(createdAt)),
    stepCount === 1 ? "1 step" : `${stepCount} steps`,
    tokens > 0 ? `${tokens.toLocaleString()} tokens` : null,
    runCodeNote({ status, errorCode }),
  ].filter((part) => part !== null);
  const title = runTitle({ driver, profile, parentRunId });
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0">
        <Link
          href={`/activity/runs/${id}`}
          className="font-medium hover:underline coarse:inline-flex coarse:min-h-tap coarse:items-center"
        >
          {title}
        </Link>
        <p className="text-sm text-muted">{meta.join(" · ")}</p>
      </div>
      <div className="flex items-center gap-3">
        <StatusPill status={runPill(status)} />
        {conversationId === null ? null : (
          <Link
            className="text-sm text-accent underline coarse:inline-flex coarse:min-h-tap coarse:items-center"
            href={`/chat/${conversationId}`}
          >
            Open chat
            {/* Every row has this link; the hidden part tells them apart for screen readers. */}
            <span className="sr-only">
              {" "}
              of {title}, {meta.join(", ")}
            </span>
          </Link>
        )}
      </div>
    </li>
  );
}

function RunList({ filter, filters }: { filter: RunTab; filters: RunFilters }) {
  const loadPage = useCallback(
    async (cursor: string | null) => await fetchRuns({ filter, filters, cursor }),
    [filter, filters],
  );
  const { view, reload, more, moreFailure, isLoadingMore } = usePagedLoad<
    RunPage["items"][number],
    RunPage
  >(loadPage);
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
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Activity</h1>
        <Link
          href="/monitoring"
          className="text-accent underline coarse:inline-flex coarse:min-h-tap coarse:items-center"
        >
          Monitoring
        </Link>
      </header>
      <Tabs label="Activity filter" options={FILTERS} value={filter} onChange={setFilter} />
      {/* A new list per tab, so paging and load state never leak between tabs. */}
      {filter === "approvals" ? (
        <ApprovalHistory />
      ) : (
        <>
          {filter === "errors" ? <DeadLetters /> : null}
          <ActivityFilterBar value={filters} onChange={setFilters} />
          <RunList key={filter} filter={filter} filters={filters} />
        </>
      )}
    </div>
  );
}
