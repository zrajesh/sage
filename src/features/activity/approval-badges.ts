/**
 * Approval badges for the activity screens. Responsibility: the label and tone of an approval's
 * status and risk. Public: approvalStatusBadge, riskTone.
 */
import type { BadgeTone } from "@/components/ui/badge";

const APPROVAL_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  consumed: { label: "Approved and used", tone: "success" },
  rejected: { label: "Rejected", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
};

export function approvalStatusBadge(status: string): { label: string; tone: BadgeTone } {
  return APPROVAL_STATUS[status] ?? { label: status, tone: "neutral" };
}

/** Risk levels are low, medium and high (approval contracts); anything else reads as high. */
export function riskTone(risk: string): BadgeTone {
  if (risk === "low") return "neutral";
  return risk === "medium" ? "warning" : "danger";
}
