"use client";
/**
 * The editor's Runs tab (design 04 section 15): each run with when it was due, whether it was a
 * test, its status, and why it failed or was skipped, newest first. Public: AutomationRuns.
 */
import Link from "next/link";
import { useCallback } from "react";
import { EmptyState } from "@/components/ui/surface";
import type { AutomationRunItem } from "@/contracts/automations";
import { LoadView, RefreshIndicator } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { fetchAutomationRuns } from "./api";
import { formatRunTime } from "./format";
import { RunStatusPill } from "./run-status-pill";

const OUTCOMES: Record<string, string> = {
  action_failed: "The action failed. Nothing was changed.",
  invalid_action: "The action could not be read. Edit and save the automation.",
  automation_not_active: "Skipped because the automation was paused.",
  schedule_changed: "Skipped because the schedule changed.",
};

function RunRow({ run }: { run: AutomationRunItem }) {
  const { reason, status, outcomeCode, scheduledFor, resultId } = run;
  const outcome = outcomeCode === null ? undefined : OUTCOMES[outcomeCode];
  return (
    <li className="flex flex-col gap-1 border-t border-border py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium tabular-nums">{formatRunTime(scheduledFor)}</span>
        <span className="text-muted">{reason === "test" ? "Test run" : "Scheduled"}</span>
        <RunStatusPill status={status} />
      </div>
      {outcome === undefined ? null : <p className="text-sm text-muted">{outcome}</p>}
      {resultId === null ? null : (
        <Link href={`/tasks/${resultId}`} className="text-sm text-accent hover:underline">
          Open the task it created
        </Link>
      )}
    </li>
  );
}

export function AutomationRuns({ automationId }: { automationId: string }) {
  const { view, reload } = useLoad(
    useCallback(() => fetchAutomationRuns(automationId), [automationId]),
  );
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
              title="No runs yet"
              description="Runs appear here once the automation is on, or after a test run."
            />
          ) : (
            <ul aria-label="Runs" className="flex flex-col">
              {runs.map((run) => (
                <RunRow key={run.id} run={run} />
              ))}
            </ul>
          )
        }
      </LoadView>
    </section>
  );
}
