"use client";
/**
 * Activity screen (design 04, section 17): the owner's runs, newest first, grouped by day, with
 * tabs for agent runs, tool calls, workflows, approvals and errors, and status, source and date
 * filters. Each row opens its run detail. Days and times follow the owner's profile time zone, so
 * the first page can be rendered on the server (ADR-149).
 * Public: ActivityScreen, type ActivityInitial.
 */
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import type { RunItem } from "@/contracts/activity";
import { StatusPill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/controls";
import { EmptyState, ErrorBlock } from "@/components/ui/surface";
import { LoadView } from "@/features/shell/load-view";
import { useHydrated } from "@/features/shell/use-hydrated";
import { usePagedLoad } from "@/features/shell/use-paged-load";
import { ActivityFilterBar, activeFilterCount } from "./activity-filters";
import { NO_RUN_FILTERS, type ActivityFilter, type RunFilters, type RunPage } from "./api";
import { ApprovalHistory } from "./approval-history";
import { DeadLetters } from "./dead-letters";
import { runCodeNote, runTitle } from "./run-format";
import { fetchRuns } from "./run-list-api";
import { runPill } from "./run-status";
import { zonedParts } from "./zoned-time";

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

/** Full day wording for a calendar day, in the browser's language; the day is never shifted. */
const dayWording = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeZone: "UTC" });

function dayGroups(items: readonly RunItem[], timeZone: string): [string, RunItem[]][] {
  const groups = new Map<string, RunItem[]>();
  for (const item of items) {
    const { day } = zonedParts(new Date(item.createdAt), timeZone);
    groups.set(day, [...(groups.get(day) ?? []), item]);
  }
  return [...groups.entries()];
}

/**
 * Days, times and numbers in the owner's time zone. Before hydration they are written plainly
 * (2027-03-12, 14:05, 1200), as the server renders them; then in the browser's language.
 */
function useRunWording(timeZone: string) {
  const isHydrated = useHydrated();
  return useMemo(() => {
    const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone });
    return {
      day: (day: string) => (isHydrated ? dayWording.format(new Date(`${day}T00:00:00Z`)) : day),
      time: (instant: string) =>
        isHydrated
          ? timeFormat.format(new Date(instant))
          : zonedParts(new Date(instant), timeZone).time,
      count: (value: number) => (isHydrated ? value.toLocaleString() : String(value)),
    };
  }, [isHydrated, timeZone]);
}

type RunWording = ReturnType<typeof useRunWording>;

function RunRow({ run, wording }: { run: RunItem; wording: RunWording }) {
  const { id, driver, conversationId, status, errorCode, createdAt, profile, parentRunId } = run;
  const { inputTokens, outputTokens, stepCount } = run;
  const tokens = inputTokens + outputTokens;
  const meta = [
    wording.time(createdAt),
    stepCount === 1 ? "1 step" : `${stepCount} steps`,
    tokens > 0 ? `${wording.count(tokens)} tokens` : null,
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

type RunListProps = {
  filter: RunTab;
  filters: RunFilters;
  timeZone: string;
  /** The server's first page, for the first view only (All, no filters). */
  initial: RunPage | undefined;
};

function RunList({ filter, filters, timeZone, initial }: RunListProps) {
  const loadPage = useCallback(
    async (cursor: string | null) => await fetchRuns({ filter, filters, timeZone, cursor }),
    [filter, filters, timeZone],
  );
  const { view, reload, more, moreFailure, isLoadingMore } = usePagedLoad<
    RunPage["items"][number],
    RunPage
  >(loadPage, initial);
  const wording = useRunWording(timeZone);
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
            {dayGroups(items, timeZone).map(([day, runs]) => (
              <section key={day} aria-label={wording.day(day)}>
                <h2 className="mb-1 text-sm font-medium text-muted">{wording.day(day)}</h2>
                <ul>
                  {runs.map((run) => (
                    <RunRow key={run.id} run={run} wording={wording} />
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

export type ActivityInitial = {
  /** The owner's profile time zone; days and times follow it (the browser's when unknown). */
  timeZone: string | undefined;
  /** The All tab's first page without filters, when the server loaded it. */
  runs: RunPage | undefined;
};

export function ActivityScreen({ initial }: { initial: ActivityInitial }) {
  const { timeZone: profileZone, runs } = initial;
  const timeZone = profileZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [filters, setFilters] = useState<RunFilters>(NO_RUN_FILTERS);
  // The server's page belongs to the first view; any change of tab or filter loads afresh.
  const [served, setServed] = useState(runs);
  const chooseFilter = (next: ActivityFilter) => {
    setServed(undefined);
    setFilter(next);
  };
  const chooseFilters = (next: RunFilters) => {
    setServed(undefined);
    setFilters(next);
  };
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
      <Tabs label="Activity filter" options={FILTERS} value={filter} onChange={chooseFilter} />
      {/* A new list per tab, so paging and load state never leak between tabs. */}
      {filter === "approvals" ? (
        <ApprovalHistory />
      ) : (
        <>
          {filter === "errors" ? <DeadLetters /> : null}
          <ActivityFilterBar value={filters} onChange={chooseFilters} />
          <RunList
            key={filter}
            filter={filter}
            filters={filters}
            timeZone={timeZone}
            initial={served}
          />
        </>
      )}
    </div>
  );
}
