/**
 * Scan dependencies in the running app (ADR-083): Sage's database, the clock, and Gmail's
 * needs-reply list read with the Google integration's token through the Gmail module.
 * Public: scanDepsFor.
 */
import { listNeedsReply } from "@/server/modules/gmail/service";
import { integrationAccess } from "@/server/modules/integrations/service";
import { getConfig } from "@/server/platform/config/config";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { getDb } from "@/server/platform/db/client";
import { integrationOAuth } from "@/server/platform/oauth/integration-oauth";
import { createProviders } from "@/server/platform/providers";
import type { ScanDeps } from "./scan";

export function scanDepsFor(userId: string): ScanDeps {
  const config = getConfig();
  const db = getDb();
  const now = () => new Date();
  const { gmailApi } = createProviders(config);
  const { accessToken, onRevoked } = integrationAccess({
    ...{ db, userId, oauth: integrationOAuth(config, "google") },
    ...{ keyring: createKeyring({ secret: config.encryptionKey }), now: now() },
  });
  return {
    ...{ db, userId, now },
    needsReply: (signal) =>
      listNeedsReply({ db, userId, accessToken, onRevoked, now, api: gmailApi, signal }),
  };
}
