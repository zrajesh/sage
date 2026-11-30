"use client";
/**
 * Run detail body (design 04, section 18): the step timeline, loaded a page at a time, and the
 * approvals the run asked for. Steps hold ids, counts and outcomes only (no personal content);
 * an approval's target is personal, so it stays hidden until the owner chooses Show.
 * Public: RunSteps, RunApprovals.
 */
import { useCallback, useState } from "react";
import type { RunApproval, RunStep } from "@/contracts/activity";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorBlock } from "@/components/ui/surface";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { fetchRunSteps, type RunStepPage } from "./api";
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
          <summary className="cursor-pointer text-muted hover:text-text">Details</summary>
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

export function RunSteps({ runId }: { runId: string }) {
  const load = useCallback(async () => await fetchRunSteps({ id: runId, cursor: null }), [runId]);
  const { view, reload, update } = useLoad<RunStepPage>(load);
  const [moreFailed, setMoreFailed] = useState<string | null | undefined>(undefined);
  const [isLoadingMore, setLoadingMore] = useState(false);
  const more = async (cursor: string) => {
    setLoadingMore(true);
    const result = await fetchRunSteps({ id: runId, cursor });
    setLoadingMore(false);
    if (result.kind !== "loaded") {
      const { requestId } = result;
      setMoreFailed(requestId);
      return;
    }
    setMoreFailed(undefined);
    const { value } = result;
    const { items: added, nextCursor } = value;
    update(({ items }) => ({ items: [...items, ...added], nextCursor }));
  };
  return (
    <section aria-labelledby="run-steps" className="flex flex-col gap-2">
      <h2 id="run-steps" className="text-lg font-semibold">
        Steps
      </h2>
      <LoadView view={view} what="the steps" onRetry={() => void reload()}>
        {({ items, nextCursor }) =>
          items.length === 0 ? (
            <EmptyState
              title="No steps recorded"
              description="This run ended before it called a model or a tool."
            />
          ) : (
            <>
              <ol aria-label="Steps">
                {items.map((step) => (
                  <StepRow key={step.id} step={step} />
                ))}
              </ol>
              {moreFailed === undefined ? null : (
                <ErrorBlock
                  message="Could not load more steps."
                  requestId={moreFailed}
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

const APPROVAL_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  consumed: { label: "Approved and used", tone: "success" },
  rejected: { label: "Rejected", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
};

function ApprovalRow({ approval }: { approval: RunApproval }) {
  const { toolId, target, risk, status } = approval;
  const [isShown, setShown] = useState(false);
  const { label, tone } = APPROVAL_STATUS[status] ?? { label: status, tone: "neutral" };
  return (
    <li className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-sm">{toolId}</p>
        <span className="flex flex-wrap gap-2">
          <Badge tone={risk === "sensitive" ? "danger" : "warning"}>
            {risk.replaceAll("_", " ")}
          </Badge>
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
