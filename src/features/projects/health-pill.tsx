/**
 * Project health pill (design 02, section 3). Responsibility: the health level as a labelled pill
 * whose reasons, each taken from a stored record, show as a tooltip and are read by screen readers.
 */
import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { Health } from "@/contracts/projects";

const LEVELS: Record<Health["level"], { label: string; tone: BadgeTone; mark: string }> = {
  on_track: { label: "On track", tone: "success", mark: "✓" },
  at_risk: { label: "At risk", tone: "warning", mark: "◐" },
  off_track: { label: "Off track", tone: "danger", mark: "✕" },
  stale: { label: "Stale", tone: "warning", mark: "◔" },
  inactive: { label: "Inactive", tone: "neutral", mark: "–" },
};

export function HealthPill({ health }: { health: Health }) {
  const { level, reasons } = health;
  const { label, tone, mark } = LEVELS[level];
  const explanation = reasons.join(" ");
  return (
    <span
      title={explanation === "" ? undefined : explanation}
      className="inline-flex shrink-0 whitespace-nowrap"
    >
      <Badge tone={tone}>
        <span aria-hidden="true" className="mr-1">
          {mark}
        </span>
        {label}
        {explanation === "" ? null : <span className="sr-only">: {explanation}</span>}
      </Badge>
    </span>
  );
}
