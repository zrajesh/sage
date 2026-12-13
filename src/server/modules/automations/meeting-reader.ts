/**
 * Reads meeting starts for upcoming meeting triggers (AUT-1, ADR-115) in the running app: the
 * owner's primary calendar through the Calendar module, with the Google integration's token and a
 * time limit. Always called outside a database transaction, so a slow provider never holds one open.
 * Calendar switched off or not connected means no meetings; a failure or time-out means
 * "unavailable", never an error for the caller. Public: readMeetingStarts, type MeetingReader.
 */
import { listEvents } from "@/server/modules/calendar/service";
import { integrationAccess, isSourceEnabled } from "@/server/modules/integrations/service";
import { getConfig } from "@/server/platform/config/config";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
import { integrationOAuth } from "@/server/platform/oauth/integration-oauth";
import { createProviders } from "@/server/platform/providers";
import { withinTime } from "@/server/platform/time/time-limit";
import { meetingStartsOf, type MeetingStarts } from "./meetings";

/** Meeting starts of one owner whose events overlap [from, to). */
export type MeetingReader = (
  userId: string,
  range: { from: Date; to: Date },
) => Promise<MeetingStarts>;

const READ_TIMEOUT_MS = 10_000;

export const readMeetingStarts: MeetingReader = async (userId, range) => {
  const config = getConfig();
  const db = getDb();
  try {
    const isEnabled = await withOwner(db, userId, (tx) => isSourceEnabled(tx, "calendar"));
    if (!isEnabled) return [];
    const now = () => new Date();
    const { calendarApi: api } = createProviders(config);
    const { accessToken, onRevoked } = integrationAccess({
      ...{ db, userId, oauth: integrationOAuth(config, "google") },
      ...{ keyring: createKeyring({ secret: config.encryptionKey }), now: now() },
    });
    const { from, to } = range;
    const events = await withinTime(READ_TIMEOUT_MS, (signal) =>
      listEvents(
        { db, userId, api, accessToken, onRevoked, now, signal },
        { from: from.toISOString(), to: to.toISOString() },
      ),
    );
    return meetingStartsOf(events);
  } catch (error: unknown) {
    log("warn", "automation.meetings_unavailable", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
    return "unavailable";
  }
};
