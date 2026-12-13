/**
 * Monitoring screen (design 04 section 19, HOME-3): how Sage is doing this week, how much model
 * quota is left today, how each model route scored in the latest evaluation, and how much of the
 * free storage and workflow events is used. Rendered on the
 * server from the page's read, so it ships no data-loading code to the browser.
 * Public: MonitoringView, MonitoringPlaceholder.
 */
import type { EvaluationNotice, MonitoringSummary } from "@/contracts/monitoring";
import { Skeleton } from "@/components/ui/surface";
import { EvaluationSection, QuotaSection, StatsSection } from "./monitoring-sections";
import { ownerDateFormats } from "./format";
import { Frame } from "./frame";
import { KeepLastLoaded } from "./refresh-controls";
import { RunsChart } from "./runs-chart";
import { StorageSection } from "./storage-section";
import { LatencyChart, TokensChart } from "./tier-charts";

type Result =
  { kind: "loaded"; summary: MonitoringSummary } | { kind: "failed"; requestId: string };

export function MonitoringPlaceholder() {
  return (
    <Frame>
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading monitoring">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((key) => (
            <Skeleton key={key} className="h-24 w-full" />
          ))}
        </div>
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    </Frame>
  );
}

export function MonitoringView({
  result,
  notice = null,
}: {
  result: Result;
  /** The outcome of a "Run smoke evaluation" form the screen was redirected back from. */
  notice?: EvaluationNotice | null;
}) {
  const summary = "summary" in result ? result.summary : null;
  // One element in both cases, so the last loaded numbers survive a failed refresh.
  return (
    <KeepLastLoaded
      content={summary === null ? null : <LoadedSections summary={summary} notice={notice} />}
      failedRequestId={requestIdOf(result)}
    />
  );
}

function requestIdOf(result: Result): string | null {
  return "requestId" in result ? result.requestId : null;
}

function LoadedSections({
  summary,
  notice,
}: {
  summary: MonitoringSummary;
  notice: EvaluationNotice | null;
}) {
  const { timeZone, stats, runsPerDay, modelUse, quota, storage, evaluation } = summary;
  const dates = ownerDateFormats(timeZone);
  // "Started" is news only while the evaluation runs; once it ends, its result line says the rest.
  const isRunning = evaluation.latestRun?.status === "running";
  const shownNotice = notice === "queued" && !isRunning ? null : notice;
  return (
    <>
      <StatsSection stats={stats} />
      <RunsChart days={runsPerDay} />
      <div className="grid gap-6 lg:grid-cols-2">
        <LatencyChart tiers={modelUse} />
        <TokensChart tiers={modelUse} />
      </div>
      <QuotaSection quota={quota} dates={dates} />
      <div id="evaluation" className="scroll-mt-20">
        <EvaluationSection evaluation={evaluation} notice={shownNotice} dates={dates} />
      </div>
      <StorageSection storage={storage} dates={dates} />
    </>
  );
}
