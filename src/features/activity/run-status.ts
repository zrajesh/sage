/**
 * Run status pills. Responsibility: map a stored run status (architecture 04) to the status pill
 * the interface shows; an unknown status shows as failed so it is never hidden. Public: runPill.
 */
import type { RunStatus } from "@/components/ui/badge";

const PILL: Record<string, RunStatus> = {
  queued: "running",
  running: "running",
  awaiting_approval: "waiting_approval",
  awaiting_quota: "waiting_quota",
  completed: "completed",
  failed: "failed",
  cancelled: "cancelled",
};

export function runPill(status: string): RunStatus {
  return PILL[status] ?? "failed";
}
