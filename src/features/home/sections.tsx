"use client";
/**
 * Home sections with live data (design 04, section 3; HOME-1): Needs your approval, Running work
 * and Project health. Each shows the standard data states (design 05): loading, error with Retry,
 * empty, loaded, and refreshing over loaded data. On phones approvals scroll sideways as a snap
 * carousel (design 06, Home). Public: ApprovalsSection, RunningSection, ProjectHealthSection,
 * CardEmpty.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { StatusPill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/surface";
import type { RunPage } from "@/features/activity/api";
import type { RunItem } from "@/contracts/activity";
import type { ApprovalItem } from "@/contracts/approvals";
import type { ProjectOverviewList } from "@/contracts/projects";
import { runPill } from "@/features/activity/run-status";
import { ApprovalRow } from "@/features/approvals/approvals-list";
import type { Decision } from "@/features/approvals/api";
import { formatAgo } from "@/features/projects/format";
import { HealthPill } from "@/features/projects/health-pill";
import { LoadView as LoadViewBlock } from "@/features/shell/load-view";
import { useHydrated } from "@/features/shell/use-hydrated";
import type { LoadView } from "@/features/shell/use-load";
import { CardLink, HomeCard } from "./home-card";

const APPROVALS_SHOWN = 3;

export function CardEmpty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted">{children}</p>;
}

function Rows({ count }: { count: number }) {
  return (
    <div className="flex flex-col gap-2" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function ApprovalsSection(props: {
  view: LoadView<ApprovalItem[]>;
  onRetry: () => void;
  onDecide: (id: string, decision: Decision) => void;
  onViewAll: () => void;
}) {
  const { view, onRetry, onDecide, onViewAll } = props;
  return (
    <HomeCard
      id="approvals"
      title="Needs your approval"
      view={view}
      actions={
        <Button variant="link" onClick={onViewAll}>
          View all
        </Button>
      }
    >
      <LoadViewBlock
        view={view}
        what="approvals"
        onRetry={onRetry}
        placeholder={<Rows count={2} />}
      >
        {(items) =>
          items.length === 0 ? (
            <CardEmpty>Nothing is waiting for your approval.</CardEmpty>
          ) : (
            <ul
              aria-label="Pending approvals"
              className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0"
            >
              {items.slice(0, APPROVALS_SHOWN).map((item) => (
                <li key={item.id} className="w-[85%] shrink-0 snap-start lg:w-auto">
                  <ApprovalRow item={item} onDecide={onDecide} isCompact />
                </li>
              ))}
            </ul>
          )
        }
      </LoadViewBlock>
    </HomeCard>
  );
}

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function RunRow({ run }: { run: RunItem }) {
  const { conversationId, status, createdAt, stepCount } = run;
  const steps = `${String(stepCount)} ${stepCount === 1 ? "step" : "steps"} so far`;
  // Times follow the browser's time zone and locale, so they appear once the page is interactive.
  const isHydrated = useHydrated();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-b-0">
      <div className="min-w-0">
        <p className="font-medium">
          {conversationId === null ? (
            "Agent run"
          ) : (
            <Link
              className="text-accent underline-offset-2 hover:underline"
              href={`/chat/${conversationId}`}
            >
              Chat reply
            </Link>
          )}
        </p>
        <p className="text-sm text-muted">
          {isHydrated ? `Started ${timeFormat.format(new Date(createdAt))}` : "Started"} · {steps}
        </p>
      </div>
      <StatusPill status={runPill(status)} />
    </li>
  );
}

export function RunningSection(props: { view: LoadView<RunPage>; onRetry: () => void }) {
  const { view, onRetry } = props;
  return (
    <HomeCard
      id="running"
      title="Running work"
      view={view}
      actions={<CardLink href="/activity">Open activity</CardLink>}
    >
      <LoadViewBlock
        view={view}
        what="running work"
        onRetry={onRetry}
        placeholder={<Rows count={2} />}
      >
        {({ items }) =>
          items.length === 0 ? (
            <CardEmpty>Nothing is running right now.</CardEmpty>
          ) : (
            <ul aria-label="Running work">
              {items.map((run) => (
                <RunRow key={run.id} run={run} />
              ))}
            </ul>
          )
        }
      </LoadViewBlock>
    </HomeCard>
  );
}

function ProjectRows({ overview }: { overview: ProjectOverviewList }) {
  const { items, total } = overview;
  const isHydrated = useHydrated();
  if (items.length === 0) {
    return (
      <CardEmpty>
        No active projects. <CardLink href="/projects">Create a project</CardLink>
      </CardEmpty>
    );
  }
  return (
    <>
      <ul aria-label="Project health">
        {items.map(({ id, name, health, nextAction, lastActivityAt }) => (
          <li key={id} className="flex flex-col gap-1 border-b border-border py-2 last:border-b-0">
            <div className="flex items-start justify-between gap-2">
              <Link
                href={`/projects/${id}`}
                className="min-w-0 font-medium break-words underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring coarse:inline-flex coarse:min-h-tap coarse:items-center"
              >
                {name}
              </Link>
              <HealthPill health={health} />
            </div>
            <p className="text-sm text-muted">
              <span className="sr-only">Next: </span>
              {nextAction.text}
            </p>
            <p className="text-xs text-muted">
              {isHydrated ? `Last activity ${formatAgo(lastActivityAt)}` : "Last activity"}
            </p>
          </li>
        ))}
      </ul>
      {total > items.length ? (
        <p className="mt-2 text-sm text-muted">
          Showing {items.length} of {total} active projects.
        </p>
      ) : null}
    </>
  );
}

export function ProjectHealthSection(props: {
  view: LoadView<ProjectOverviewList>;
  onRetry: () => void;
}) {
  const { view, onRetry } = props;
  return (
    <HomeCard
      id="projects"
      title="Project health"
      view={view}
      actions={<CardLink href="/projects">All projects</CardLink>}
    >
      <LoadViewBlock view={view} what="projects" onRetry={onRetry} placeholder={<Rows count={3} />}>
        {(overview) => <ProjectRows overview={overview} />}
      </LoadViewBlock>
    </HomeCard>
  );
}
