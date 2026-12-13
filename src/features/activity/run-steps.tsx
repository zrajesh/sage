"use client";
/**
 * Run detail body (design 04, section 18): the step timeline, loaded a page at a time and loaded
 * again, with every page already opened, whenever `refreshKey` changes (the run moved on), the approvals the run asked for, and the
 * plan changes it made after failed steps (ADR-090). Steps hold ids, counts and outcomes only (no personal content);
 * an approval's target is personal, so it stays hidden until the owner chooses Show.
 * Public: RunSteps, RunApprovals, RunPlanChanges.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { PlanChange, RunApproval, RunStep } from "@/contracts/activity";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorBlock } from "@/components/ui/surface";
import { LoadView } from "@/features/shell/load-view";
import { usePagedLoad } from "@/features/shell/use-paged-load";
import { loadedValue } from "@/features/shell/use-load";
import { approvalStatusBadge, riskTone } from "./approval-badges";
import { fetchRunSteps, type RunStepPage } from "./api";
import { loadPagesUpTo } from "./load-pages";
import { formatDuration } from "./run-format";

const STEP_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  ok: { label: "Done", tone: "success" },
  error: { label: "Failed", tone: "danger" },
  skipped: { label: "Not run", tone: "neutral" },
};

const OUTCOME: Record<string, string> = {
  succeeded: "The tool ran and succeeded.",
  failed: "The tool ran and failed.",
  refused: "Sage refused this call (not allowed or not asked for).",
  needs_approval: "Waiting for your approval; nothing ran.",
  rate_limited:
    "The service was limiting requests, so nothing ran. Sage tries again once it resets.",
};

const KIND_LABEL: Record<string, string> = {
  model: "Model call",
  tool: "Tool call",
  plan: "Plan",
  summary: "Summary",
};

function KindIcon({ kind }: { kind: string }) {
  // Model steps show a spark, tool steps a wrench, anything else a dot.
  const path =
    kind === "model"
      ? "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"
      : kind === "tool"
        ? "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"
        : "M12 12h.01";
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 text-muted">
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
        <path d={path} />
      </svg>
    </span>
  );
}

function StepRow({ step }: { step: RunStep }) {
  const { sequence, kind, status, provider, toolId, outcome, latencyMs } = step;
  const { inputTokens, outputTokens } = step;
  const { label, tone } = STEP_STATUS[status] ?? { label: status, tone: "neutral" };
  const name = kind === "tool" ? (toolId ?? "Unknown tool") : (provider ?? "Unknown model");
  const tokens = inputTokens + outputTokens;
  const meta = [
    latencyMs === null ? null : formatDuration(latencyMs),
    tokens > 0 ? `${tokens.toLocaleString()} tokens` : null,
  ].filter((part) => part !== null);
  return (
    <li className="flex gap-3 border-b border-border py-3 last:border-b-0">
      <KindIcon kind={kind} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-words font-medium">
            {sequence}. {KIND_LABEL[kind] ?? kind} ·{" "}
            <span className="font-mono text-sm">{name}</span>
          </p>
          <Badge tone={tone}>{label}</Badge>
        </div>
        {meta.length === 0 ? null : <p className="text-sm text-muted">{meta.join(" · ")}</p>}
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer text-muted hover:text-text coarse:min-h-tap coarse:py-3">
            Details<span className="sr-only"> of step {sequence}</span>
          </summary>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted">Input tokens</dt>
            <dd>{inputTokens.toLocaleString()}</dd>
            <dt className="text-muted">Output tokens</dt>
            <dd>{outputTokens.toLocaleString()}</dd>
            {outcome === null ? null : (
              <>
                <dt className="text-muted">Outcome</dt>
                <dd>{OUTCOME[outcome] ?? outcome}</dd>
              </>
            )}
          </dl>
          <p className="mt-1 text-xs text-muted">
            Sage keeps no message text in a run&apos;s steps; the conversation holds it.
          </p>
        </details>
      </div>
    </li>
  );
}

export function RunSteps(props: { runId: string; isFinished: boolean; refreshKey: string }) {
  const { runId, isFinished, refreshKey } = props;
  // How many steps are shown, so a reload (the run moved on) brings back every page the owner opened.
  const shownCount = useRef(0);
  const loadPage = useCallback(
    async (cursor: string | null) => {
      const page = async (at: string | null) => await fetchRunSteps({ id: runId, cursor: at });
      return cursor === null ? await loadPagesUpTo(page, shownCount.current) : await page(cursor);
    },
    [runId],
  );
  const { view, reload, more, moreFailure, isLoadingMore } = usePagedLoad<
    RunStepPage["items"][number],
    RunStepPage
  >(loadPage);
  const count = loadedValue(view)?.items.length ?? 0;
  const shownKey = useRef(refreshKey);
  useEffect(() => {
    if (shownKey.current === refreshKey) return;
    shownKey.current = refreshKey;
    shownCount.current = count;
    void reload();
  }, [refreshKey, reload, count]);
  return (
    <section aria-labelledby="run-steps" className="flex flex-col gap-2">
      <h2 id="run-steps" className="text-lg font-semibold">
        Steps
      </h2>
      <LoadView view={view} what="the steps" onRetry={() => void reload()}>
        {({ items, nextCursor }) =>
          items.length === 0 ? (
            <EmptyState
              level={3}
              title={isFinished ? "No steps recorded" : "No steps yet"}
              description={
                isFinished
                  ? "This run ended before it called a model or a tool."
                  : "Steps appear here as the run works."
              }
            />
          ) : (
            <>
              <ol aria-label="Steps">
                {items.map((step) => (
                  <StepRow key={step.id} step={step} />
                ))}
              </ol>
              {moreFailure === null ? null : (
                <ErrorBlock
                  message="Could not load more steps."
                  requestId={moreFailure.requestId}
                  onRetry={() => nextCursor !== null && void more(nextCursor)}
                />
              )}
              {nextCursor === null ? null : (
                <Button
                  variant="secondary"
                  loading={isLoadingMore}
                  onClick={() => void more(nextCursor)}
                >
                  Load more steps
                </Button>
              )}
            </>
          )
        }
      </LoadView>
    </section>
  );
}

function ApprovalRow({ approval }: { approval: RunApproval }) {
  const { toolId, target, risk, status } = approval;
  const [isShown, setShown] = useState(false);
  const { label, tone } = approvalStatusBadge(status);
  return (
    <li className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-sm">{toolId}</p>
        <span className="flex flex-wrap gap-2">
          <Badge tone={riskTone(risk)}>{risk} risk</Badge>
          <Badge tone={tone}>{label}</Badge>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Target:</span>
        {isShown ? (
          <span className="min-w-0 break-words">{target}</span>
        ) : (
          <span aria-hidden="true" className="select-none blur-sm">
            {"•".repeat(Math.min(24, Math.max(6, target.length)))}
          </span>
        )}
        <Button
          variant="link"
          size="sm"
          aria-expanded={isShown}
          onClick={() => {
            setShown(!isShown);
          }}
        >
          {isShown ? "Hide" : "Show"}
        </Button>
      </div>
    </li>
  );
}

export function RunApprovals({ approvals }: { approvals: readonly RunApproval[] }) {
  if (approvals.length === 0) return null;
  return (
    <section aria-labelledby="run-approvals" className="flex flex-col gap-2">
      <h2 id="run-approvals" className="text-lg font-semibold">
        Approvals
      </h2>
      <ul>
        {approvals.map((approval) => (
          <ApprovalRow key={approval.id} approval={approval} />
        ))}
      </ul>
    </section>
  );
}

/** How a failed step went wrong, in words; unknown statuses are shown as they are. */
const FAILURE: Record<string, string> = {
  failed: "failed",
  refused: "was refused",
  denied: "was not approved",
  outcome_unknown: "ended with an unknown outcome",
  rate_limited: "was turned away by a service limiting requests",
  invalid_input: "got input it could not use",
  unknown_tool: "is not a known tool",
  tool_not_offered: "is not one of this run's tools",
  repeated_call_blocked: "was repeated too often",
};

function PlanChangeRow({ change, number }: { change: PlanChange; number: number }) {
  const { toolId, status, notRun } = change;
  return (
    <li className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-words">
          {number}. <span className="font-mono text-sm">{toolId}</span>{" "}
          {FAILURE[status] ?? status.replaceAll("_", " ")}
        </p>
        <Badge tone="warning">Plan changed</Badge>
      </div>
      <p className="min-w-0 break-words text-sm text-muted">
        {notRun.length === 0
          ? "Nothing else was planned with it."
          : `Not run, as they were planned with it: ${notRun.join(", ")}.`}
      </p>
    </li>
  );
}

/** Failed steps after which the run changed its plan instead of going on (ADR-090). */
export function RunPlanChanges({ changes }: { changes: readonly PlanChange[] }) {
  if (changes.length === 0) return null;
  return (
    <section aria-labelledby="run-plan-changes" className="flex flex-col gap-2">
      <h2 id="run-plan-changes" className="text-lg font-semibold">
        Plan changes
      </h2>
      <p className="text-sm text-muted">
        When a step failed, Sage left the rest of that step unrun and chose another way.
      </p>
      <ol aria-label="Plan changes">
        {changes.map((change, index) => (
          <PlanChangeRow key={index} change={change} number={index + 1} />
        ))}
      </ol>
    </section>
  );
}
