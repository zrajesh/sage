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
import { LoadFailedBlock, RefreshButton } from "./refresh-controls";
import { RunsChart } from "./runs-chart";
import { StorageSection } from "./storage-section";
import { LatencyChart, TokensChart } from "./tier-charts";

type Result =
  { kind: "loaded"; summary: MonitoringSummary } | { kind: "failed"; requestId: string };

function Frame({ action, children }: { action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Monitoring</h1>
        {action}
      </header>
      {children}
    </div>
  );
}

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
  if (result.kind === "failed") {
    const { requestId } = result;
    return (
      <Frame>
        <LoadFailedBlock requestId={requestId} />
      </Frame>
    );
  }
  const { summary } = result;
  const { stats, runsPerDay, modelUse, quota, storage, evaluation } = summary;
  return (
    <Frame action={<RefreshButton />}>
      <StatsSection stats={stats} />
      <RunsChart days={runsPerDay} />
      <div className="grid gap-6 lg:grid-cols-2">
        <LatencyChart tiers={modelUse} />
        <TokensChart tiers={modelUse} />
      </div>
      <QuotaSection quota={quota} />
      <div id="evaluation" className="scroll-mt-20">
        <EvaluationSection evaluation={evaluation} notice={notice} />
      </div>
      <StorageSection storage={storage} />
    </Frame>
  );
}
