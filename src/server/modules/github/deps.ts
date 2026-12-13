/**
 * The GitHub dependencies for one owner, shared by the endpoints and background work. Kept apart
 * from the endpoints so background modules never load the dispatcher through them (an import
 * cycle). Public: githubDepsFor.
 */
import { integrationAccess } from "@/server/modules/integrations/service";
import { getConfig } from "@/server/platform/config/config";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { getDb } from "@/server/platform/db/client";
import { integrationOAuth } from "@/server/platform/oauth/integration-oauth";
import { createProviders } from "@/server/platform/providers";
import type { GithubDeps } from "./service";

/** The GitHub dependencies for one request; the access token is read (and refreshed) on use. */
export function githubDepsFor(userId: string): GithubDeps {
  const config = getConfig();
  const db = getDb();
  const integration = {
    db,
    userId,
    oauth: integrationOAuth(config, "github"),
    keyring: createKeyring({ secret: config.encryptionKey }),
    now: new Date(),
  };
  const { githubApi } = createProviders(config);
  const { accessToken, onRevoked } = integrationAccess(integration);
  return { db, userId, api: githubApi, accessToken, onRevoked };
}
