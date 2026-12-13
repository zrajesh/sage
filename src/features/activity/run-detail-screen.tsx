"use client";
/**
 * Run detail (`/activity/runs/[id]`, design 04 section 18): status, trigger, timing, tokens,
 * models and taint, with Cancel while the run is unfinished, Retry (in its chat) when it failed,
 * and Copy run ID; then approvals, plan changes after failed steps and the step timeline. While the run is unfinished the screen
 * refreshes itself, steps included. A run that is gone or not the owner's shows a not-found state.
 * Public: RunDetailScreen.
 */
import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import type { RunDetail } from "@/contracts/activity";
import { Badge, StatusPill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Banner, EmptyState, Skeleton } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { ElapsedTime } from "@/features/shell/elapsed";
import { LoadView } from "@/features/shell/load-view";
import { loadedValue, useLoad, type LoadView as View } from "@/features/shell/use-load";
import { usePollWhile } from "@/features/shell/use-poll-while";
import { fetchRun, requestCancel } from "./api";
import { formatDuration, runError, runTitle, runTrigger, SERVICE_WAIT_CODE } from "./run-format";
import { runPill } from "./run-status";
import { RunApprovals, RunPlanChanges, RunSteps } from "./run-steps";

const UNFINISHED = new Set(["queued", "running", "awaiting_approval", "awaiting_quota"]);
const POLL_MS = 5000;
const startFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const resumeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function isMissing(view: View<RunDetail>): boolean {
  if (view.kind !== "failed") return false;
  const { failure } = view;
  return failure.status === 404;
}

function CopyIdButton({ id }: { id: string }) {
  const toast = useToast();
  const copy = () => {
    navigator.clipboard.writeText(id).then(
      () => {
        toast({ title: "Run ID copied", tone: "success" });
      },
      () => {
        toast({ title: "Could not copy", tone: "danger" });
      },
    );
  };
  return (
    <Button variant="ghost" size="icon" aria-label="Copy run ID" title="Copy run ID" onClick={copy}>
      <svg
        aria-hidden="true"
        width={16}
        height={16}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9 9h11v11H9zM5 15H4V4h11v1" />
      </svg>
    </Button>
  );
}

function RunActions({ run, onChanged }: { run: RunDetail; onChanged: () => void }) {
  const { id, status, conversationId, isCancelRequested } = run;
  const toast = useToast();
  const [isCancelling, setCancelling] = useState(false);
  const cancel = async () => {
    setCancelling(true);
    const isDone = await requestCancel(id);
    setCancelling(false);
    toast(
      isDone
        ? { title: "Cancel requested", tone: "success" }
        : { title: "Could not cancel. The run may have finished.", tone: "danger" },
    );
    onChanged();
  };
  const canCancel = UNFINISHED.has(status) && !isCancelRequested;
  const canRetry = status === "failed" && conversationId !== null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canCancel ? (
        <Button size="sm" variant="secondary" loading={isCancelling} onClick={() => void cancel()}>
          Cancel
        </Button>
      ) : null}
      {canRetry ? (
        <Link
          href={`/chat/${conversationId}`}
          className="inline-flex h-7 items-center rounded-md border border-border-strong bg-surface px-2.5 text-sm font-medium hover:bg-surface-2 [@media(pointer:coarse)]:min-h-[44px]"
        >
          Retry in chat
        </Link>
      ) : null}
      <CopyIdButton id={id} />
    </div>
  );
}

/** "external_action" reads as "External action". */
function intentLabel(intent: string): string {
  const words = intent.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function Facts({ run }: { run: RunDetail }) {
  const { driver, conversationId, startedAt, durationMs, inputTokens, outputTokens, models } = run;
  const { profile, parentRunId, intent } = run;
  const facts: [string, ReactNode][] = [
    ["Trigger", runTrigger({ driver, conversationId, profile, parentRunId })],
    ...(intent === null ? [] : [["Intent", intentLabel(intent)] as [string, ReactNode]]),
    ["Started", startFormat.format(new Date(startedAt))],
    [
      durationMs === null ? "Elapsed" : "Duration",
      durationMs === null ? <ElapsedTime since={startedAt} /> : formatDuration(durationMs),
    ],
    [
      "Tokens",
      `${(inputTokens + outputTokens).toLocaleString()} (${inputTokens.toLocaleString()} in, ${outputTokens.toLocaleString()} out)`,
    ],
    ["Models", models.length === 0 ? "None" : models.join(", ")],
  ];
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {facts.map(([term, value]) => (
        <div key={term} className="min-w-0">
          <dt className="text-muted">{term}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Links between a run and the sub-runs it delegated to (ADR-085). */
function RelatedRuns({ run }: { run: RunDetail }) {
  const { parentRunId, subRunIds } = run;
  if (parentRunId === null && subRunIds.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm [&>a]:[@media(pointer:coarse)]:inline-flex [&>a]:[@media(pointer:coarse)]:min-h-[44px] [&>a]:[@media(pointer:coarse)]:items-center">
      {parentRunId === null ? null : (
        <Link className="text-accent underline" href={`/activity/runs/${parentRunId}`}>
          Open the run that delegated this
        </Link>
      )}
      {subRunIds.map((subRunId, index) => (
        <Link key={subRunId} className="text-accent underline" href={`/activity/runs/${subRunId}`}>
          {subRunIds.length === 1 ? "Open sub-run" : `Open sub-run ${String(index + 1)}`}
        </Link>
      ))}
    </div>
  );
}

function RunErrorBanner({ code }: { code: string }) {
  const { category, text } = runError(code);
  return (
    <Banner tone="danger">
      <span className="font-medium">{category} error:</span> {text}
    </Banner>
  );
}

function RunBody({ run, onChanged }: { run: RunDetail; onChanged: () => void }) {
  const { approvals, id, status, updatedAt, inputTokens, outputTokens, planChanges } = run;
  // Any change to the run (a new step adds tokens or touches it) reloads the steps.
  const stepsKey = `${status}|${updatedAt}|${inputTokens}|${outputTokens}`;
  return (
    <div className="flex flex-col gap-6">
      <RunHeader run={run} onChanged={onChanged} />
      <RunApprovals approvals={approvals} />
      <RunPlanChanges changes={planChanges} />
      <RunSteps runId={id} isFinished={!UNFINISHED.has(status)} refreshKey={stepsKey} />
    </div>
  );
}

function RunHeader({ run, onChanged }: { run: RunDetail; onChanged: () => void }) {
  const { status, driver, conversationId, errorCode, isTainted, isCancelRequested, resumeAt } = run;
  const { profile, parentRunId } = run;
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold">{runTitle({ driver, profile, parentRunId })}</h1>
        <StatusPill status={runPill(status)} />
        {isTainted ? <Badge tone="warning">Read external content</Badge> : null}
      </div>
      <RunActions run={run} onChanged={onChanged} />
      <Facts run={run} />
      {conversationId === null ? null : (
        <Link className="self-start text-sm text-accent underline" href={`/chat/${conversationId}`}>
          Open chat
        </Link>
      )}
      <RelatedRuns run={run} />
      {isCancelRequested && UNFINISHED.has(status) ? (
        <Banner tone="info">Cancel requested. The run stops at its next step.</Banner>
      ) : null}
      {status === "awaiting_quota" && resumeAt !== null && !isCancelRequested ? (
        <Banner tone="info">
          {errorCode === SERVICE_WAIT_CODE
            ? "A connected service is limiting requests. The same step runs again at "
            : "All models for this task are at today's limit. Resumes at "}
          {resumeFormat.format(new Date(resumeAt))}.
        </Banner>
      ) : null}
      {errorCode === null || errorCode === SERVICE_WAIT_CODE ? null : (
        <RunErrorBanner code={errorCode} />
      )}
    </header>
  );
}

export function RunDetailScreen({ runId }: { runId: string }) {
  const load = useCallback(async () => await fetchRun(runId), [runId]);
  const { view, reload } = useLoad(load);
  const refresh = useCallback(() => void reload(), [reload]);
  const status = loadedValue(view)?.status;
  usePollWhile(refresh, status !== undefined && UNFINISHED.has(status), POLL_MS);
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
      <Link href="/activity" className="self-start text-sm text-muted hover:text-text">
        ← Activity
      </Link>
      {isMissing(view) ? (
        <EmptyState
          title="This run does not exist"
          description="The link may be wrong, or the run belongs to another account."
          action={
            <Link href="/activity" className="font-medium underline">
              All activity
            </Link>
          }
        />
      ) : (
        <LoadView
          view={view}
          what="this run"
          onRetry={refresh}
          placeholder={<Skeleton className="h-40 w-full" />}
        >
          {(run) => <RunBody run={run} onChanged={refresh} />}
        </LoadView>
      )}
    </div>
  );
}
