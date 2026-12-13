"use client";
/**
 * One tool's permission row (design 04 section 16): its name, risk badge and Off, Ask every time or Automatic;
 * sensitive and acting tools always ask and show a lock. Used by the Manage sheet and Settings.
 * Public: ToolRow.
 */
import { Badge } from "@/components/ui/badge";
import { SegmentedControl } from "@/components/ui/controls";
import type { IntegrationTool, ToolPermissionMode } from "@/contracts/integrations";

const RISK_LABELS: Record<
  IntegrationTool["risk"],
  { label: string; tone: "neutral" | "info" | "warning" | "danger" }
> = {
  read: { label: "Read", tone: "neutral" },
  internal_write: { label: "Internal write", tone: "info" },
  external_write: { label: "External write", tone: "warning" },
  sensitive: { label: "Sensitive", tone: "danger" },
};

const ALL_MODES = [
  { value: "off", label: "Off" },
  { value: "ask", label: "Ask every time" },
  { value: "allow", label: "Automatic" },
] as const satisfies readonly { value: ToolPermissionMode; label: string }[];

const ASKING_MODES = ALL_MODES.slice(0, 2);

function LockMark() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 11h12v9H6zM8 11V8a4 4 0 018 0v3" />
    </svg>
  );
}

export function ToolRow(props: {
  tool: IntegrationTool;
  pendingMode: ToolPermissionMode | undefined;
  onChange: (mode: ToolPermissionMode) => void;
}) {
  const { tool, pendingMode, onChange } = props;
  const { label, risk, mode, canAllow } = tool;
  const { label: riskLabel, tone } = RISK_LABELS[risk];
  return (
    <li className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{label}</span>
        <Badge tone={tone}>{riskLabel}</Badge>
        {canAllow ? null : (
          <span className="inline-flex items-center gap-1 text-xs text-muted">
            <LockMark />
            Always asks
          </span>
        )}
      </div>
      <div>
        <SegmentedControl
          label={`Permission for ${label}`}
          options={canAllow ? ALL_MODES : ASKING_MODES}
          value={pendingMode ?? mode}
          onChange={onChange}
          activation="manual"
        />
        <span role="status" className="ml-2 text-xs text-muted">
          {pendingMode === undefined ? "" : "Saving…"}
        </span>
      </div>
    </li>
  );
}
