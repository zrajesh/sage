/**
 * Reads important mail arrivals for important mail triggers (AUT-1, ADR-117) in the running app: the
 * messages waiting for the owner's reply, through the Gmail module, with the Google integration's
 * token and a time limit. Only the arrival instants leave this module; no message text does. Always
 * called outside a database transaction, so a slow provider never holds one open. Gmail switched off
 * or not connected means no mail; a failure or time-out means "unavailable", never an error for the
 * caller. Public: readMailArrivals, type MailReader.
 */
import { listNeedsReply } from "@/server/modules/gmail/service";
import { integrationAccess, isSourceEnabled } from "@/server/modules/integrations/service";
import { getConfig } from "@/server/platform/config/config";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
import { integrationOAuth } from "@/server/platform/oauth/integration-oauth";
import { createProviders } from "@/server/platform/providers";
import { withinTime } from "@/server/platform/time/time-limit";
import type { MailArrivals } from "./mail-arrivals";

/** Arrival instants of one owner's important mail in the needs-reply window. */
export type MailReader = (userId: string) => Promise<MailArrivals>;

const READ_TIMEOUT_MS = 10_000;

export const readMailArrivals: MailReader = async (userId) => {
  const config = getConfig();
  const db = getDb();
  try {
    const isEnabled = await withOwner(db, userId, (tx) => isSourceEnabled(tx, "gmail"));
    if (!isEnabled) return [];
    const now = () => new Date();
    const { gmailApi: api } = createProviders(config);
    const { accessToken, onRevoked } = integrationAccess({
      ...{ db, userId, oauth: integrationOAuth(config, "google") },
      ...{ keyring: createKeyring({ secret: config.encryptionKey }), now: now() },
    });
    const waiting = await withinTime(READ_TIMEOUT_MS, (signal) =>
      listNeedsReply({ db, userId, api, accessToken, onRevoked, now, signal }),
    );
    return waiting
      .map(({ sentAt }) => new Date(sentAt))
      .filter((at) => !Number.isNaN(at.getTime()));
  } catch (error: unknown) {
    log("warn", "automation.mail_unavailable", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
    return "unavailable";
  }
};
