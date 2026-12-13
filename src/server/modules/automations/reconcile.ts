/**
 * The daily reconciler (AUT-1; architecture 07 section 2; ADR-042, ADR-115). Responsibility: plan
 * every owner's automation runs for the next day and a bit. Owners with a meeting trigger have their
 * calendar read first, and owners with an important mail trigger their mailbox, outside the planning
 * transaction; new important mail queues its runs (ADR-117). Public: reconcileAll.
 */
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { queueMailRuns } from "./arrivals";
import type { MailReader } from "./mail-reader";
import type { MeetingReader } from "./meeting-reader";
import { followsMail, followsMeetings, meetingWindow } from "./meeting-runs";
import * as repository from "./repository";
import { PLANNING_HORIZON_HOURS, planOwner } from "./service";

/** Plans every owner's runs. Safe to repeat and to run in several processes. */
export async function reconcileAll(
  db: Db,
  options: { now?: Date; hours?: number; readMeetings?: MeetingReader; readMail?: MailReader } = {},
): Promise<{ owners: number; planned: number }> {
  const { now = new Date(), hours = PLANNING_HORIZON_HOURS, readMeetings, readMail } = options;
  const owners = await repository.listPlanningOwners(db);
  let planned = 0;
  for (const userId of owners) {
    const needsCalendar =
      readMeetings !== undefined && (await withOwner(db, userId, followsMeetings));
    const meetings = needsCalendar
      ? await readMeetings(userId, meetingWindow(now, hours))
      : undefined;
    const needsMail = readMail !== undefined && (await withOwner(db, userId, followsMail));
    const mail = needsMail ? await readMail(userId) : "unavailable";
    planned += await withOwner(db, userId, async (tx) => {
      const scheduled = await planOwner(tx, {
        ...{ userId, from: now, hours },
        ...(meetings === undefined ? {} : { meetings }),
      });
      const arrived =
        mail === "unavailable" ? 0 : await queueMailRuns(tx, { userId, arrivals: mail });
      return scheduled + arrived;
    });
  }
  return { owners: owners.length, planned };
}
