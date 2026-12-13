/**
 * Badge and status pill (design 02, section 3). Responsibility: soft-colour labels. Status is
 * never colour alone: every pill carries a text label and a distinct dot shape.
 * Public: Badge, MarkedBadge, StatusPill, RunStatus.
 */
import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-2 text-muted",
  accent: "bg-accent-soft text-accent-soft-fg",
  success: "bg-success-soft text-success-soft-fg",
  warning: "bg-warning-soft text-warning-soft-fg",
  danger: "bg-danger-soft text-danger-soft-fg",
  info: "bg-info-soft text-info-soft-fg",
};

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex h-5 items-center rounded-sm px-1.5 text-xs font-medium ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

export type RunStatus =
  | "running"
  | "waiting_approval"
  | "waiting_quota"
  | "needs_input"
  | "completed"
  | "failed"
  | "cancelled"
  | "paused";

const STATUS: Record<RunStatus, { label: string; tone: BadgeTone; mark: string }> = {
  running: { label: "Running", tone: "info", mark: "●" },
  waiting_approval: { label: "Waiting for approval", tone: "warning", mark: "◐" },
  waiting_quota: { label: "Waiting for quota", tone: "warning", mark: "◔" },
  needs_input: { label: "Needs your answer", tone: "warning", mark: "?" },
  completed: { label: "Completed", tone: "success", mark: "✓" },
  failed: { label: "Failed", tone: "danger", mark: "✕" },
  cancelled: { label: "Cancelled", tone: "neutral", mark: "–" },
  paused: { label: "Paused", tone: "neutral", mark: "‖" },
};

/** A soft label with a text label and a distinct mark, for states that are not run statuses. */
export function MarkedBadge({
  label,
  tone,
  mark,
}: {
  label: string;
  tone: BadgeTone;
  mark: string;
}) {
  return (
    <Badge tone={tone}>
      <span aria-hidden="true" className="mr-1">
        {mark}
      </span>
      {label}
    </Badge>
  );
}

export function StatusPill({ status }: { status: RunStatus }) {
  return <MarkedBadge {...STATUS[status]} />;
}
