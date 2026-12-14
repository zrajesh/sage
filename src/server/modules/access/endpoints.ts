/**
 * Endpoint-level wiring for sign-in: binds the web flow to the shared configuration, database and
 * providers, and turns results into responses, so route files stay one call long.
 * Public: startGithub, completeGithub, testSignInResponse, signOutResponse, sessionStatus.
 */
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { ApiError } from "@/server/platform/http/api-error";
import { clientAddress } from "@/server/platform/http/client-address";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { log } from "@/server/platform/http/logger";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { createProviders } from "@/server/platform/providers";
import {
  beginGithubSignIn,
  finishGithubSignIn,
  requireSession,
  returnCookies,
  returnPathOf,
  signOut,
  testSignIn,
} from "./web";

function withCookies(response: Response, cookies: string[]): Response {
  const { headers } = response;
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  return response;
}

function redirect(location: string, cookies: string[]): Response {
  return withCookies(new Response(null, { status: 303, headers: { location } }), cookies);
}

/**
 * Sign-in endpoints are public, so each client has its own bucket (ADR-136): one shared bucket let
 * anyone keep the owner from signing in by spending it.
 */
async function limitSignIn(request: Request): Promise<void> {
  const bucket = `auth:sign-in:${clientAddress(request)}`;
  await enforceRateLimit(getDb(), { bucket, limit: 30, windowSeconds: 60 });
}

export async function startGithub(request: Request): Promise<Response> {
  await limitSignIn(request);
  const config = getConfig();
  const { location, cookie } = beginGithubSignIn(config, new Date());
  return redirect(location, [cookie, ...returnCookies(config, request)]);
}

function signInFailure(appUrl: string, error: unknown): Response {
  const reason = error instanceof ApiError && error.status === 403 ? "refused" : "failed";
  const location = new URL("/sign-in", appUrl);
  location.searchParams.set("error", reason);
  return redirect(location.toString(), []);
}

function logSignInFailure(error: unknown): void {
  if (error instanceof ApiError) {
    const { code } = error;
    log("warn", "sign_in.failed", { code });
    return;
  }
  log("error", "sign_in.failed", { causeName: error instanceof Error ? error.name : typeof error });
}

export async function completeGithub(request: Request): Promise<Response> {
  const config = getConfig();
  await limitSignIn(request);
  try {
    const { cookies } = await finishGithubSignIn({
      sql: getDb(),
      config,
      github: createProviders(config).github,
      request,
      now: new Date(),
    });
    const { path, cookies: returnCleared } = returnPathOf(config, request);
    return redirect(new URL(path, config.appUrl).toString(), [...cookies, ...returnCleared]);
  } catch (error) {
    logSignInFailure(error);
    return signInFailure(config.appUrl, error);
  }
}

export async function testSignInResponse(request: Request): Promise<Response> {
  const config = getConfig();
  assertSameOrigin(request, config.appUrl);
  const { cookies } = await testSignIn({ sql: getDb(), config, request, now: new Date() });
  return withCookies(Response.json({ status: "signed_in" }), cookies);
}

export async function signOutResponse(request: Request): Promise<Response> {
  const config = getConfig();
  assertSameOrigin(request, config.appUrl);
  const { cookies } = await signOut({ sql: getDb(), config, request, now: new Date() });
  return withCookies(Response.json({ status: "signed_out" }), cookies);
}

export async function sessionStatus(request: Request): Promise<Response> {
  await requireSession({ sql: getDb(), config: getConfig(), request, now: new Date() });
  return Response.json({ status: "signed_in" });
}

/** The signed-in owner's ID for a request, or a 401. Other routes use this to scope their work. */
export async function ownerOf(request: Request): Promise<string> {
  const { userId } = await requireSession({
    sql: getDb(),
    config: getConfig(),
    request,
    now: new Date(),
  });
  return userId;
}
