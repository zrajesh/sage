/**
 * Briefing dependencies in the running app (ADR-073): Sage's database, the clock, and Calendar and
 * Gmail read with the Google integration's token through their own modules. Used by the briefing
 * endpoints and the briefing workflow. Public: briefingDepsFor.
 */
import { listEvents } from "@/server/modules/calendar/service";
import { listNeedsReply } from "@/server/modules/gmail/service";
import { integrationAccess } from "@/server/modules/integrations/service";
import { getConfig } from "@/server/platform/config/config";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { getDb } from "@/server/platform/db/client";
import { integrationOAuth } from "@/server/platform/oauth/integration-oauth";
import { createProviders } from "@/server/platform/providers";
import type { BriefingDeps } from "./sources";

/** Briefing dependencies for one owner: Sage's database and the Google readers. */
export function briefingDepsFor(userId: string): BriefingDeps {
  const config = getConfig();
  const db = getDb();
  const now = () => new Date();
  const { gmailApi, calendarApi } = createProviders(config);
  const { accessToken, onRevoked } = integrationAccess({
    ...{ db, userId, oauth: integrationOAuth(config, "google") },
    ...{ keyring: createKeyring({ secret: config.encryptionKey }), now: now() },
  });
  const google = { db, userId, accessToken, onRevoked, now };
  return {
    ...{ db, userId, now },
    readers: {
      events: (range, signal) => listEvents({ ...google, api: calendarApi, signal }, range),
      needsReply: (signal) => listNeedsReply({ ...google, api: gmailApi, signal }),
    },
  };
}
