"use client";
/**
 * The editor's summary and actions (design 04 section 15; design 06 section 5). The summary shows
 * the expected cost before activation (AUT-6): runs and background events a month, model use per
 * run. Wide screens show it as a side card; phones pin it as a collapsible bar above the actions.
 * Activation itself is confirmed with the estimate of the version just saved.
 * Public: SummaryCard, SummaryBar, EditorActions, ActivateDialog.
 */
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card } from "@/components/ui/surface";
import type {
  AutomationDetail,
  AutomationEstimate,
  AutomationStatus,
} from "@/contracts/automations";
import type { EditorAction, PendingActivation } from "./use-automation-editor";

const modelUse = (tokens: number) =>
  tokens === 0 ? "None" : `About ${tokens.toLocaleString("en-US")} tokens`;

/** "About 30 runs a month, 90 background events a month. Model use per run: none." */
export function estimateSentence(estimate: AutomationEstimate): string {
  const { runsPerMonth, workflowEventsPerMonth, modelTokensPerRun } = estimate;
  const runs = `About ${String(runsPerMonth)} run${runsPerMonth === 1 ? "" : "s"} a month`;
  const events = `${String(workflowEventsPerMonth)} background events a month`;
  const model = modelUse(modelTokensPerRun);
  return `${runs}, ${events}. Model use per run: ${model === "None" ? "none" : model}.`;
}

function EstimateList({ detail }: { detail: AutomationDetail | undefined }) {
  if (detail === undefined) {
    return <p className="text-sm text-muted">The estimate appears when you save.</p>;
  }
  const { estimate } = detail;
  const { runsPerMonth, workflowEventsPerMonth, modelTokensPerRun } = estimate;
  const rows = [
    { label: "Runs a month", value: String(runsPerMonth) },
    { label: "Background events a month", value: String(workflowEventsPerMonth) },
    {
      label: "Model use per run",
      value: modelUse(modelTokensPerRun),
    },
  ];
  return (
    <dl className="flex flex-col gap-2 text-sm">
      {rows.map(({ label, value }) => (
        <div key={label} className="flex justify-between gap-3">
          <dt className="text-muted">{label}</dt>
          <dd className="font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SummaryCard({ detail }: { detail: AutomationDetail | undefined }) {
  return (
    <Card title="Summary" description="Based on the saved schedule.">
      <EstimateList detail={detail} />
    </Card>
  );
}

function summaryLine(detail: AutomationDetail | undefined): string {
  if (detail === undefined) return "Summary after saving";
  const { estimate } = detail;
  const { runsPerMonth } = estimate;
  return `About ${String(runsPerMonth)} runs a month`;
}

/** Phones and tablets: a bar pinned above the bottom navigation with the actions inside. */
export function SummaryBar({
  detail,
  children,
}: {
  detail: AutomationDetail | undefined;
  children: ReactNode;
}) {
  return (
    <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-col gap-2 border-t border-border bg-surface px-4 py-3 sm:bottom-0 lg:hidden">
      <details className="text-sm">
        <summary className="flex min-h-[44px] cursor-pointer items-center font-medium">
          {summaryLine(detail)}
        </summary>
        <div className="pt-1 pb-2">
          <EstimateList detail={detail} />
        </div>
      </details>
      {children}
    </div>
  );
}

export function EditorActions(props: {
  status: AutomationStatus;
  busy: EditorAction | null;
  onAction: (action: EditorAction) => void;
}) {
  const { status, busy, onAction } = props;
  const isActive = status === "active";
  const button = (action: EditorAction) => ({
    loading: busy === action,
    disabled: busy !== null && busy !== action,
    onClick: () => {
      onAction(action);
    },
  });
  return (
    <div className="flex w-full flex-wrap gap-2 lg:justify-end">
      <Button {...button("test")}>Test run</Button>
      {isActive ? <Button {...button("pause")}>Pause</Button> : null}
      {isActive ? null : (
        <Button {...button("save")}>{status === "draft" ? "Save draft" : "Save changes"}</Button>
      )}
      <Button variant="primary" {...button(isActive ? "save" : "activate")}>
        {isActive ? "Save changes" : "Activate"}
      </Button>
    </div>
  );
}

/** Shown after saving: activation goes ahead only once the owner has seen the estimate (AUT-6). */
export function ActivateDialog(props: {
  pending: PendingActivation | null;
  isActivating: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { pending, isActivating, onConfirm, onCancel } = props;
  return (
    <ConfirmDialog
      open={pending !== null}
      onClose={onCancel}
      title="Turn on this automation?"
      description={pending === null ? "" : estimateSentence(pending.estimate)}
      confirmLabel="Turn on"
      destructive={false}
      pending={isActivating}
      onConfirm={onConfirm}
    />
  );
}
