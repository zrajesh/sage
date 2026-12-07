/**
 * HTTP side of the owner's browser sites (ADV-3, ADR-087): read and replace the allowed-domain list.
 * Writes check the origin and a rate limit; entries that can never be allowed (local names, address
 * literals, private suffixes) are refused by name. Public: getBrowserSitesResponse,
 * setBrowserSitesResponse.
 */
import { browserSitesSchema, MAX_BROWSER_SITES } from "@/contracts/browser";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { getAllowedHosts, parseAllowedHosts, setAllowedHosts } from "./allowed-hosts";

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
  await enforceRateLimit(getDb(), {
    bucket: `browser-sites:write:${userId}`,
    limit: 60,
    windowSeconds: 600,
  });
  const body: unknown = await request.json().catch(() => undefined);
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
