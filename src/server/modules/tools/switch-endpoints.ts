/**
 * HTTP side of a list of tool switches in Settings (design 04 section 16; ADR-088, ADR-130): read
 * the owner's mode for each tool of a fixed catalog and change one. Writes check the origin and a
 * rate limit; a tool outside the catalog is not found, and "automatic" is refused for tools that
 * always ask. Public (through service.ts): toolSwitchesResponse, setToolSwitchResponse,
 * type SwitchCatalogTool.
 */
import { toolPermissionInputSchema, type IntegrationTool } from "@/contracts/integrations";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { permissionRows, setToolMode, type PermissionTarget } from "./permissions";
import { readJsonBody } from "@/server/platform/http/limited-form";

export type SwitchCatalogTool = PermissionTarget & { label: string };

async function rows(userId: string, catalog: readonly SwitchCatalogTool[]) {
  return await withOwner(getDb(), userId, (tx) => permissionRows(tx, catalog));
}

export async function toolSwitchesResponse(input: {
  userId: string;
  catalog: readonly SwitchCatalogTool[];
}): Promise<Response> {
  const { userId, catalog } = input;
  const tools: IntegrationTool[] = await rows(userId, catalog);
  return Response.json({ tools });
}

export async function setToolSwitchResponse(input: {
  request: Request;
  userId: string;
  toolId: string;
  catalog: readonly SwitchCatalogTool[];
  /** Rate-limit bucket name for this list's writes (60 per 10 minutes per owner). */
  bucket: string;
}): Promise<Response> {
  const { request, userId, toolId, catalog, bucket } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `${bucket}:${userId}`,
    limit: 60,
    windowSeconds: 600,
  });
  const tool = catalog.find(({ id }) => id === toolId);
  if (tool === undefined) {
    throw errors.notFound();
  }
  const body: unknown = await readJsonBody(request);
  const { success, data } = toolPermissionInputSchema.safeParse(body);
  if (!success) {
    throw errors.invalidInput("Choose off, ask every time or automatic.");
  }
  const { mode } = data;
  const isSaved = await withOwner(getDb(), userId, (tx) => setToolMode(tx, { userId, tool, mode }));
  if (!isSaved) {
    throw errors.conflict("tool_always_asks", "This tool always asks before it runs.");
  }
  const saved = (await rows(userId, catalog)).find(({ id }) => id === toolId);
  return Response.json({ tool: saved });
}
