/**
 * Task deadline triggers (AUT-1, ADR-113, ADR-114). Responsibility: the run instants for "a lead
 * time before an open task's due day ends", and whether a stored run still matches a due task when
 * it wakes. A due date has no time, so the deadline is the end of that day in the owner's time
 * zone. Tasks due on the same day share one run (the run key is automation plus instant).
 * Public: deadlineInstants, deadlineStillDue, deadlineRunsPerMonth.
 */
import { LEAD_MINUTES_DEFAULT, type EventTrigger } from "@/contracts/automations";
import type { Tx } from "@/server/platform/db/tx";
import { endOfLocalDay, localDateAt } from "@/server/platform/time/schedule";
import * as repository from "./repository";

const MINUTE_MS = 60_000;
const MONTH_DAYS = 30;
const DAY_MS = 86_400_000;

const leadMsOf = ({ leadMinutes = LEAD_MINUTES_DEFAULT }: EventTrigger) => leadMinutes * MINUTE_MS;

/** The run instants in [from, to): each due day's end minus the lead time. */
export async function deadlineInstants(
  tx: Tx,
  input: { trigger: EventTrigger; timeZone: string; from: Date; to: Date },
): Promise<Date[]> {
  const { trigger, timeZone, from, to } = input;
  const leadMs = leadMsOf(trigger);
  const first = localDateAt(from, timeZone);
  const last = localDateAt(new Date(to.getTime() + leadMs), timeZone);
  const instants: Date[] = [];
  for (const due of await repository.openTaskDueDates(tx, first, last)) {
    const at = new Date(endOfLocalDay(due, timeZone).getTime() - leadMs);
    if (at >= from && at < to) instants.push(at);
  }
  return instants;
}

/** Whether a run stored for `at` still belongs to an open task's due day (it may have moved). */
export async function deadlineStillDue(
  tx: Tx,
  input: { trigger: EventTrigger; timeZone: string; at: Date },
): Promise<boolean> {
  const { trigger, timeZone, at } = input;
  const leadMs = leadMsOf(trigger);
  // The deadline is a midnight; one millisecond before it is still the due day.
  const due = localDateAt(new Date(at.getTime() + leadMs - 1), timeZone);
  if (endOfLocalDay(due, timeZone).getTime() - leadMs !== at.getTime()) return false;
  const dates = await repository.openTaskDueDates(tx, due, due);
  return dates.length > 0;
}

/** The estimate: one run per distinct due day of open tasks in the next 30 days (ADR-114). */
export async function deadlineRunsPerMonth(
  tx: Tx,
  input: { timeZone: string; now: Date },
): Promise<number> {
  const { timeZone, now } = input;
  const first = localDateAt(now, timeZone);
  const last = localDateAt(new Date(now.getTime() + MONTH_DAYS * DAY_MS), timeZone);
  return (await repository.openTaskDueDates(tx, first, last)).length;
}
