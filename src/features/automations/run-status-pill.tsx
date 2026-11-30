/** A run's status as a pill with a text label and a dot shape (design 02, section 3). */
import { Badge } from "@/components/ui/badge";
import type { AutomationRunStatus } from "@/contracts/automations";
import { RUN_STATUS } from "./format";

export function RunStatusPill({ status }: { status: AutomationRunStatus }) {
  const { label, tone, mark } = RUN_STATUS[status];
  return (
    <Badge tone={tone}>
      <span aria-hidden="true" className="mr-1">
        {mark}
      </span>
      {label}
    </Badge>
  );
}
