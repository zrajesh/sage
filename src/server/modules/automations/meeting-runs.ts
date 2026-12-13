/**
 * Calendar reads around meeting runs (AUT-1, ADR-115). Responsibility: decide when the calendar must
 * be read and for which window, outside any transaction: for planning, only for owners with an active
 * meeting automation; for a run about to wake, from its time to the longest lead after it.
 * Whether the mailbox must be read for important mail is decided here too (ADR-117).
 * Public: followsMeetings, followsMail, meetingWindow, runMeetingStarts.
 */
import { automationTriggerSchema, type AutomationTrigger } from "@/contracts/automations";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import type { MeetingReader } from "./meeting-reader";
import { isMailTrigger } from "./mail-arrivals";
import { isMeetingTrigger, MEETING_LOOKAHEAD_MS, type MeetingStarts } from "./meetings";
import * as repository from "./repository";

const HOUR_MS = 3_600_000;

async function anyActive(tx: Tx, matches: (trigger: AutomationTrigger) => boolean) {
  return (await repository.listActive(tx)).some(({ trigger }) => {
    const { success, data } = automationTriggerSchema.safeParse(trigger);
    return success && matches(data);
  });
}

/** Whether any of the owner's active automations follows meetings, so the calendar must be read. */
export async function followsMeetings(tx: Tx): Promise<boolean> {
  return await anyActive(tx, isMeetingTrigger);
}

/** Whether any of the owner's active automations follows important mail, so Gmail must be read. */
export async function followsMail(tx: Tx): Promise<boolean> {
  return await anyActive(tx, isMailTrigger);
}

/** The meetings to read for planning `hours` from `from`: the horizon plus the longest lead. */
export function meetingWindow(from: Date, hours: number): { from: Date; to: Date } {
  return { from, to: new Date(from.getTime() + hours * HOUR_MS + MEETING_LOOKAHEAD_MS) };
}

/**
 * The meeting starts a run needs to check on waking; undefined when the run does not follow
 * meetings (or is not the owner's). Reads meetings starting up to the longest lead after the run.
 */
export async function runMeetingStarts(
  db: Db,
  input: { userId: string; runId: string; readMeetings: MeetingReader },
): Promise<MeetingStarts | undefined> {
  const { userId, runId, readMeetings } = input;
  const run = await withOwner(db, userId, (tx) => repository.findRunTrigger(tx, runId));
  if (run === undefined) return undefined;
  const { trigger, scheduled_for: at } = run;
  const { success, data } = automationTriggerSchema.safeParse(trigger);
  if (!success || !isMeetingTrigger(data)) return undefined;
  return await readMeetings(userId, {
    from: at,
    to: new Date(at.getTime() + MEETING_LOOKAHEAD_MS + 1),
  });
}
