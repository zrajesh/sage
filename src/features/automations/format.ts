/** Wording for automation screens: run times in the viewer's zone and run status pills. */
import type { BadgeTone } from "@/components/ui/badge";
import type { AutomationRunStatus } from "@/contracts/automations";

const timeFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** "Tue 1 Dec, 08:00" for an instant. */
export function formatRunTime(isoTime: string): string {
  return timeFormat.format(new Date(isoTime));
}

/** Label, tone and dot shape for a run status; status is never colour alone (design 02). */
export const RUN_STATUS: Record<
  AutomationRunStatus,
  { label: string; tone: BadgeTone; mark: string }
> = {
  scheduled: { label: "Scheduled", tone: "neutral", mark: "○" },
  running: { label: "Running", tone: "accent", mark: "●" },
  completed: { label: "Completed", tone: "success", mark: "✓" },
  failed: { label: "Failed", tone: "danger", mark: "✕" },
  skipped: { label: "Skipped", tone: "neutral", mark: "–" },
};
