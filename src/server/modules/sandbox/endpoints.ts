/**
 * HTTP side of the owner's browser sites (ADV-3, ADR-087): read and replace the allowed-domain list.
 * Writes check the origin and a rate limit; entries that can never be allowed (local names, address
 * literals, private suffixes) are refused by name. The owner's switch for each sandbox and browser
 * tool (ADR-088) uses the same tool permissions as integration tools. Public: getBrowserSitesResponse,
 * setBrowserSitesResponse, getSandboxToolsResponse, setSandboxToolModeResponse.
 */
import { browserSitesSchema, MAX_BROWSER_SITES } from "@/contracts/browser";
import { setToolSwitchResponse, toolSwitchesResponse } from "@/server/modules/tools/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { getAllowedHosts, parseAllowedHosts, setAllowedHosts } from "./allowed-hosts";
import { SANDBOX_TOOL_CATALOG } from "./tool-catalog";
import { readJsonBody } from "@/server/platform/http/limited-form";

async function limitWrites(userId: string): Promise<void> {
  await enforceRateLimit(getDb(), {
    bucket: `browser-sites:write:${userId}`,
    limit: 60,
    windowSeconds: 600,
  });
}

export async function getBrowserSitesResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  const allowedHosts = await withOwner(getDb(), userId, getAllowedHosts);
  return Response.json({ allowedHosts });
}

export async function setBrowserSitesResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await limitWrites(userId);
  const body: unknown = await readJsonBody(request);
  const { allowedHosts: entries } = browserSitesSchema.parse(body);
  const parsed = parseAllowedHosts(entries);
  if ("invalid" in parsed) {
    const { invalid } = parsed;
    throw errors.invalidInput(
      "Only public website names can be allowed, such as docs.example.org.",
      { invalid },
    );
  }
  if ("tooMany" in parsed) {
    throw errors.invalidInput(`You can allow up to ${MAX_BROWSER_SITES} sites.`);
  }
  const allowedHosts = await withOwner(getDb(), userId, (tx) =>
    setAllowedHosts(tx, { userId, hosts: parsed.hosts }),
  );
  return Response.json({ allowedHosts });
}

export async function getSandboxToolsResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  return await toolSwitchesResponse({ userId, catalog: SANDBOX_TOOL_CATALOG });
}

/** Shares the browser sites' write limit. */
export async function setSandboxToolModeResponse(input: {
  request: Request;
  userId: string;
  toolId: string;
}): Promise<Response> {
  return await setToolSwitchResponse({
    ...input,
    catalog: SANDBOX_TOOL_CATALOG,
    bucket: "browser-sites:write",
  });
}
