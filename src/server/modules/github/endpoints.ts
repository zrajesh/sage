/**
 * GitHub endpoints (PRD GH; architecture 02 `/integrations` and `/webhooks/github`; ADR-057).
 * The owner lists repositories and chooses which Sage may read or write; writes need the same
 * origin and share a per-owner limit. Webhooks are signed instead and need no session.
 * Public: one `...Response` function per route.
 */
import { repositoryAccessInputSchema, type GithubEventSummary } from "@/contracts/github";
import { integrationAccess } from "@/server/modules/integrations/service";
import { getConfig } from "@/server/platform/config/config";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { readLimitedText } from "@/server/platform/http/limited-form";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { integrationOAuth } from "@/server/platform/oauth/integration-oauth";
import { createProviders } from "@/server/platform/providers";
import { listWebhookEvents } from "./repository";
import { listRepositoryChoices, setRepositoryAccess, type GithubDeps } from "./service";
import { kickDispatcher } from "@/workflows/dispatcher";
import { receiveGithubWebhook } from "./webhooks";

type Owner = { request: Request; userId: string };

const EVENT_LIST_LIMIT = 50;
/** Sage keeps three small events; anything larger is refused before it is read whole. */
const WEBHOOK_MAX_BYTES = 1_000_000;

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

export async function listRepositoriesResponse(input: Owner): Promise<Response> {
  const { userId } = input;
  return Response.json({ repositories: await listRepositoryChoices(githubDepsFor(userId)) });
}

export async function setRepositoryAccessResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `integrations:write:${userId}`,
    limit: 30,
    windowSeconds: 600,
  });
  const body: unknown = await request.json().catch(() => undefined);
  const { success, data } = repositoryAccessInputSchema.safeParse(body);
  if (!success) {
    throw errors.invalidInput("Choose a repository and read, write or none.");
  }
  return Response.json(await setRepositoryAccess(githubDepsFor(userId), data));
}

export async function listGithubEventsResponse(input: Owner): Promise<Response> {
  const { userId } = input;
  const rows = await withOwner(getDb(), userId, (tx) => listWebhookEvents(tx, EVENT_LIST_LIMIT));
  const events: GithubEventSummary[] = rows.map(({ receivedAt, ...rest }) => ({
    ...rest,
    receivedAt: receivedAt.toISOString(),
  }));
  return Response.json({ events });
}

export async function githubWebhookResponse(request: Request): Promise<Response> {
  const { headers } = request;
  const result = await receiveGithubWebhook({
    db: getDb(),
    secret: getConfig().githubWebhookSecret,
    body: await readLimitedText(request, WEBHOOK_MAX_BYTES),
    signature: headers.get("x-hub-signature-256"),
    event: headers.get("x-github-event"),
    deliveryId: headers.get("x-github-delivery"),
    now: new Date(),
  });
  // A new event may have queued automation runs (ADR-116); start them now, not at the next visit.
  if (result.status === "recorded") kickDispatcher();
  return Response.json(result, { status: 202 });
}
