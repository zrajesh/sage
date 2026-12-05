/**
 * Integration endpoints (PRD INT; architecture 02 `/integrations`; ADR-056). Connect starts the
 * provider's consent with a signed state held in a per-provider cookie; the callback requires the
 * same state, stores the account and returns the browser to the Integrations page with
 * `?connected=` or `?error=`. Writes need the same origin and share a per-owner limit.
 * The Manage sheet reads each tool's permission and the provider's history; a permission change is
 * a write like the others. Public: one `...Response` function per route.
 */
import {
  integrationProviderSchema,
  toolPermissionInputSchema,
  type ConnectError,
  type IntegrationProviderId,
  type IntegrationTool,
} from "@/contracts/integrations";
import { OAUTH_STATE_TTL_MS, verifyOAuthState } from "@/server/modules/access/service";
import { canAllow, setToolMode, toolModes } from "@/server/modules/tools/service";
import { getConfig } from "@/server/platform/config/config";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { ProviderError } from "@/server/platform/errors";
import { errors } from "@/server/platform/http/api-error";
import {
  clearCookie,
  cookieName,
  readCookie,
  serializeCookie,
} from "@/server/platform/http/cookies";
import { log } from "@/server/platform/http/logger";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { integrationOAuth } from "@/server/platform/oauth/integration-oauth";
import { TOOL_CATALOG } from "./catalog";
import {
  beginConnect,
  checkIntegrationHealth,
  connectAccount,
  disconnectIntegration,
  integrationHistory,
  listIntegrations,
  type IntegrationDeps,
} from "./service";

type Owner = { request: Request; userId: string };
type ProviderRoute = Owner & { provider: string };

function stateSecret(): string {
  const { authSecret } = getConfig();
  if (authSecret === undefined) {
    throw errors.unavailable();
  }
  return authSecret;
}

function parseProvider(value: string) {
  const { success, data } = integrationProviderSchema.safeParse(value);
  if (!success) {
    throw errors.notFound();
  }
  return data;
}

function depsFor(userId: string, provider: string): IntegrationDeps {
  const config = getConfig();
  return {
    db: getDb(),
    userId,
    oauth: integrationOAuth(config, parseProvider(provider)),
    keyring: createKeyring({ secret: config.encryptionKey }),
    now: new Date(),
  };
}

const isSecure = () => getConfig().appUrl.startsWith("https://");
const stateCookie = (provider: string) => cookieName(`sage_connect_${provider}`, isSecure());
const callbackUrl = (provider: string) =>
  new URL(`/api/v1/integrations/${provider}/callback`, getConfig().appUrl).toString();

async function limitWrites(userId: string): Promise<void> {
  await enforceRateLimit(getDb(), {
    bucket: `integrations:write:${userId}`,
    limit: 30,
    windowSeconds: 600,
  });
}

function redirect(location: string, cookies: string[]): Response {
  const response = new Response(null, { status: 303, headers: { location } });
  for (const cookie of cookies) {
    response.headers.append("set-cookie", cookie);
  }
  return response;
}

export async function listIntegrationsResponse(input: Owner): Promise<Response> {
  const { userId } = input;
  const integrations = await withOwner(getDb(), userId, (tx) => listIntegrations(tx));
  return Response.json({ integrations });
}

/** Starts consent: a top-level navigation, so it is a GET that changes nothing but a cookie. */
export async function startConnectResponse(input: ProviderRoute): Promise<Response> {
  const { userId, provider } = input;
  await limitWrites(userId);
  const { oauth, now } = depsFor(userId, provider);
  const { location, state } = beginConnect({
    oauth,
    stateSecret: stateSecret(),
    redirectUri: callbackUrl(provider),
    now,
  });
  const cookie = serializeCookie(stateCookie(provider), state, {
    secure: isSecure(),
    maxAgeSeconds: OAUTH_STATE_TTL_MS / 1000,
  });
  return redirect(location, [cookie]);
}

function connectError(error: unknown): ConnectError {
  if (error instanceof ProviderError) {
    return error.isRetryable ? "unavailable" : "denied";
  }
  throw error;
}

export async function completeConnectResponse(input: ProviderRoute): Promise<Response> {
  // Not limited on its own: it needs the signed state that only a limited connect start sets.
  const { request, userId, provider } = input;
  const deps = depsFor(userId, provider);
  const params = new URL(request.url).searchParams;
  const page = new URL("/integrations", getConfig().appUrl);
  const cleared = clearCookie(stateCookie(provider), isSecure());
  const isStateValid = verifyOAuthState({
    secret: stateSecret(),
    fromQuery: params.get("state"),
    fromCookie: readCookie(request, stateCookie(provider)),
    now: deps.now,
  });
  const code = params.get("code");
  if (!isStateValid || code === null) {
    page.searchParams.set("error", "expired" satisfies ConnectError);
    return redirect(page.toString(), [cleared]);
  }
  try {
    await connectAccount({ ...deps, code, redirectUri: callbackUrl(provider) });
    page.searchParams.set("connected", provider);
  } catch (error) {
    const reason = connectError(error);
    log("warn", "integrations.connect_failed", { provider, reason });
    page.searchParams.set("error", reason);
  }
  return redirect(page.toString(), [cleared]);
}

export async function checkHealthResponse(input: ProviderRoute): Promise<Response> {
  const { request, userId, provider } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await limitWrites(userId);
  return Response.json(await checkIntegrationHealth(depsFor(userId, provider)));
}

export async function disconnectResponse(input: ProviderRoute): Promise<Response> {
  const { request, userId, provider } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await limitWrites(userId);
  return Response.json(await disconnectIntegration(depsFor(userId, provider)));
}

type ToolRoute = ProviderRoute & { toolId: string };

async function toolsOf(
  userId: string,
  provider: IntegrationProviderId,
): Promise<IntegrationTool[]> {
  const catalog = TOOL_CATALOG[provider];
  const modes = await withOwner(getDb(), userId, (tx) => toolModes(tx, catalog));
  return catalog.map((tool) => {
    const { id, label, risk } = tool;
    return { id, label, risk, mode: modes.get(id) ?? "ask", canAllow: canAllow(tool) };
  });
}

export async function manageIntegrationResponse(input: ProviderRoute): Promise<Response> {
  const { userId } = input;
  const provider = parseProvider(input.provider);
  const tools = await toolsOf(userId, provider);
  const history = await withOwner(getDb(), userId, (tx) => integrationHistory(tx, provider));
  return Response.json({ tools, history });
}

export async function setToolPermissionResponse(input: ToolRoute): Promise<Response> {
  const { request, userId, toolId } = input;
  const provider = parseProvider(input.provider);
  assertSameOrigin(request, getConfig().appUrl);
  await limitWrites(userId);
  const tool = TOOL_CATALOG[provider].find(({ id }) => id === toolId);
  if (tool === undefined) {
    throw errors.notFound();
  }
  const body: unknown = await request.json().catch(() => undefined);
  const { success, data } = toolPermissionInputSchema.safeParse(body);
  if (!success) {
    throw errors.invalidInput("Choose off, ask every time or automatic.");
  }
  const { mode } = data;
  const isSaved = await withOwner(getDb(), userId, (tx) => setToolMode(tx, { userId, tool, mode }));
  if (!isSaved) {
    throw errors.conflict("tool_always_asks", "This tool always asks before it runs.");
  }
  const saved = (await toolsOf(userId, provider)).find(({ id }) => id === toolId);
  return Response.json({ tool: saved });
}
