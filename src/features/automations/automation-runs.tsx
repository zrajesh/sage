"use client";
/**
 * The editor's Runs tab (design 04 section 15): each run with when it was due, whether it was a
 * test or started by hand, its status, and why it failed or was skipped, newest first. A failed run
 * offers Retry, which runs the action again for real. Public: AutomationRuns.
 */
import Link from "next/link";
import { useCallback } from "react";
import { EmptyState } from "@/components/ui/surface";
import type { AutomationRunItem } from "@/contracts/automations";
import { LoadView, RefreshIndicator } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { fetchAutomationRuns, runAutomationNow } from "./api";
import { runNowToast } from "./automation-actions";
import { formatRunTime } from "./format";
import { RunStatusPill } from "./run-status-pill";

const OUTCOMES: Record<string, string> = {
  action_failed: "The action failed. Nothing was changed.",
  invalid_action: "The action could not be read. Edit and save the automation.",
  automation_not_active: "Skipped because the automation was paused.",
  schedule_changed: "Skipped because the schedule changed.",
  deadline_changed: "Skipped because no open task is due then any more.",
  meeting_changed: "Skipped because no meeting starts then any more.",
  calendar_unavailable: "Skipped because Google Calendar could not be read.",
};

const REASON_LABEL = { schedule: "Scheduled", test: "Test run", manual: "Run by you" } as const;

/** What a run's result is: a task, or the research run a monitor started (ADR-069). */
export type RunResultKind = "task" | "research";

const RESULT_LINKS: Record<RunResultKind, { href: (id: string) => string; label: string }> = {
  task: { href: (id) => `/tasks/${id}`, label: "Open the task it created" },
  research: { href: (id) => `/knowledge/research/${id}`, label: "Open the research it started" },
};

function RunRow(props: { run: AutomationRunItem; resultKind: RunResultKind; onRetry: () => void }) {
  const { run, resultKind, onRetry } = props;
  const link = RESULT_LINKS[resultKind];
  const { reason, status, outcomeCode, scheduledFor, resultId } = run;
  const outcome = outcomeCode === null ? undefined : OUTCOMES[outcomeCode];
  return (
    <li className="flex flex-col gap-1 border-t border-border py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium tabular-nums">{formatRunTime(scheduledFor)}</span>
        <span className="text-muted">{REASON_LABEL[reason]}</span>
        <RunStatusPill status={status} />
        {status === "failed" ? (
          <Button variant="ghost" size="sm" onClick={onRetry}>
            Retry
          </Button>
        ) : null}
      </div>
      {outcome === undefined ? null : <p className="text-sm text-muted">{outcome}</p>}
      {resultId === null ? null : (
        <Link href={link.href(resultId)} className="text-sm text-accent hover:underline">
          {link.label}
        </Link>
      )}
    </li>
  );
}

export function AutomationRuns(props: { automationId: string; resultKind: RunResultKind }) {
  const { automationId, resultKind } = props;
  const { view, reload } = useLoad(
    useCallback(() => fetchAutomationRuns(automationId), [automationId]),
  );
  const showToast = useToast();
  const retry = async () => {
    showToast(runNowToast(await runAutomationNow(automationId)));
    await reload();
  };
  return (
    <section aria-labelledby="automation-runs-heading" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h2 id="automation-runs-heading" className="text-base font-semibold">
          Runs
        </h2>
        <RefreshIndicator view={view} />
      </div>
      <LoadView view={view} what="runs" onRetry={() => void reload()}>
        {(runs) =>
          runs.length === 0 ? (
            <EmptyState
              level={3}
              title="No runs yet"
              description="Runs appear here once the automation is on, or after a test run."
            />
          ) : (
            <ul aria-label="Runs" className="flex flex-col">
              {runs.map((run) => (
                <RunRow
                  key={run.id}
                  run={run}
                  resultKind={resultKind}
                  onRetry={() => void retry()}
                />
              ))}
            </ul>
          )
        }
      </LoadView>
    </section>
  );
}
