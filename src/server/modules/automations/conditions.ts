/**
 * Condition triggers (AUT-1, ADR-113). Responsibility: decide whether an automation's condition
 * holds for the owner now. The planner asks; a run is stored at most once a UTC day.
 * The same conditions make up an automation's optional "If" section (AUT-2, ADR-118), checked when
 * a planned run wakes.
 * Public: conditionHolds, conditionInstants, unmetConditionReason.
 */
import {
  AUTO_PAUSE_FAILURES,
  automationConditionsSchema,
  INACTIVE_DAYS_DEFAULT,
  type ConditionTrigger,
} from "@/contracts/automations";
import type { Tx } from "@/server/platform/db/tx";
import * as signals from "./signals";

const DAY_MS = 86_400_000;

type ConditionCheck = { trigger: ConditionTrigger; timeZone: string; now: Date };

/** Whether a condition holds now, read in the owner's transaction. */
export async function conditionHolds(tx: Tx, input: ConditionCheck): Promise<boolean> {
  const { trigger, timeZone, now } = input;
  const { condition, days = INACTIVE_DAYS_DEFAULT } = trigger;
  if (condition === "project_inactive") {
    return await signals.hasInactiveProject(tx, new Date(now.getTime() - days * DAY_MS));
  }
  if (condition === "task_overdue") {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
    return await signals.hasOverdueTask(tx, today);
  }
  const failures = await signals.countFailuresSince(tx, new Date(now.getTime() - DAY_MS));
  return failures >= AUTO_PAUSE_FAILURES;
}

/**
 * The run instants for a condition: none when it does not hold, otherwise the start of the UTC day,
 * so planning again the same day adds nothing. That instant has passed, so the run starts at once.
 */
export async function conditionInstants(tx: Tx, input: ConditionCheck): Promise<Date[]> {
  const { now } = input;
  if (!(await conditionHolds(tx, input))) return [];
  return [new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS)];
}

/**
 * Why an automation's "If" conditions stop a run that is otherwise still wanted (AUT-2, ADR-118):
 * "condition_not_met" when any condition does not hold now (all must hold), "invalid_conditions"
 * when the stored list breaks its contract, else null.
 */
export async function unmetConditionReason(
  tx: Tx,
  input: { conditions: unknown; timeZone: string; now: Date },
): Promise<string | null> {
  const { conditions, timeZone, now } = input;
  const { success, data } = automationConditionsSchema.safeParse(conditions);
  if (!success) return "invalid_conditions";
  for (const item of data) {
    const trigger = { type: "condition" as const, ...item };
    if (!(await conditionHolds(tx, { trigger, timeZone, now }))) return "condition_not_met";
  }
  return null;
}
