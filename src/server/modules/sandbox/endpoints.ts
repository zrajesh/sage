/**
 * HTTP side of the owner's browser sites (ADV-3, ADR-087): read and replace the allowed-domain list.
 * Writes check the origin and a rate limit; entries that can never be allowed (local names, address
 * literals, private suffixes) are refused by name. The owner's switch for each sandbox and browser
 * tool (ADR-088) uses the same tool permissions as integration tools. Public: getBrowserSitesResponse,
 * setBrowserSitesResponse, getSandboxToolsResponse, setSandboxToolModeResponse.
 */
import { browserSitesSchema, MAX_BROWSER_SITES } from "@/contracts/browser";
import { toolPermissionInputSchema, type IntegrationTool } from "@/contracts/integrations";
import { permissionRows, setToolMode } from "@/server/modules/tools/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { getAllowedHosts, parseAllowedHosts, setAllowedHosts } from "./allowed-hosts";
import { SANDBOX_TOOL_CATALOG } from "./tool-catalog";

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

async function sandboxTools(userId: string): Promise<IntegrationTool[]> {
  return await withOwner(getDb(), userId, (tx) => permissionRows(tx, SANDBOX_TOOL_CATALOG));
}

export async function getSandboxToolsResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  return Response.json({ tools: await sandboxTools(userId) });
}

export async function setSandboxToolModeResponse(input: {
  request: Request;
  userId: string;
  toolId: string;
}): Promise<Response> {
  const { request, userId, toolId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await limitWrites(userId);
  const tool = SANDBOX_TOOL_CATALOG.find(({ id }) => id === toolId);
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
  const saved = (await sandboxTools(userId)).find(({ id }) => id === toolId);
  return Response.json({ tool: saved });
}
