/**
 * MCP server endpoints (PRD MCP; architecture 02 `/integrations`; ADR-060). The owner lists, adds,
 * checks again and removes remote MCP servers and reviews their tools. Writes need the same origin
 * and share the per-owner integrations limit; adding and checking also reach the server, so they
 * have a tighter limit of their own. Answers never carry the credential or server error text.
 * Public: one `...Response` function per route.
 */
import * as z from "zod/mini";
import { addMcpServerInputSchema, reviewMcpToolInputSchema } from "@/contracts/mcp";
import { getConfig } from "@/server/platform/config/config";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { ApiError, errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { createProviders } from "@/server/platform/providers";
import {
  addMcpServer,
  listMcpServers,
  refreshMcpServer,
  removeMcpServer,
  reviewMcpTool,
  type McpDeps,
} from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";

type Owner = { request: Request; userId: string };
type ServerRoute = Owner & { serverId: string };
type ToolRoute = ServerRoute & { name: string };

const FAILURE_MESSAGES = {
  unreachable: "Sage could not reach that server. Check the address and try again.",
  credential_refused: "The server refused the credentials.",
  invalid_answer: "The server's answer was not a valid tool list.",
  credential_unreadable:
    "Sage can no longer read the saved access token. Remove the server and add it again.",
} as const;

function depsFor(userId: string): McpDeps {
  const config = getConfig();
  return {
    db: getDb(),
    userId,
    client: createProviders(config).mcp,
    keyring: createKeyring({ secret: config.encryptionKey }),
    now: () => new Date(),
  };
}

async function guardWrite(input: Owner & { reachesServer: boolean }): Promise<void> {
  const { request, userId, reachesServer } = input;
  assertSameOrigin(request, getConfig().appUrl);
  const db = getDb();
  await enforceRateLimit(db, {
    bucket: `integrations:write:${userId}`,
    limit: 30,
    windowSeconds: 600,
  });
  if (reachesServer) {
    await enforceRateLimit(db, { bucket: `mcp:discover:${userId}`, limit: 10, windowSeconds: 600 });
  }
}

function parseServerId(value: string): string {
  const { success, data } = z.uuid().safeParse(value);
  if (!success) {
    throw errors.notFound();
  }
  return data;
}

async function readBody(request: Request): Promise<unknown> {
  const body: unknown = await readJsonBody(request);
  return body;
}

function discoveryFailed(code: keyof typeof FAILURE_MESSAGES): ApiError {
  return new ApiError({ status: 422, code: `mcp_${code}`, message: FAILURE_MESSAGES[code] });
}

export async function listMcpServersResponse(input: Owner): Promise<Response> {
  const { userId } = input;
  return Response.json({ servers: await withOwner(getDb(), userId, listMcpServers) });
}

export async function addMcpServerResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  await guardWrite({ request, userId, reachesServer: true });
  const { success, data } = addMcpServerInputSchema.safeParse(await readBody(request));
  if (!success) {
    throw errors.invalidInput("Give the server a name and an https:// address.");
  }
  const result = await addMcpServer(depsFor(userId), data);
  switch (result.status) {
    case "ok": {
      const { server, skippedTools } = result;
      return Response.json({ server, skippedTools }, { status: 201 });
    }
    case "duplicate":
      throw errors.conflict("mcp_duplicate", "That server is already added.");
    case "too_many":
      throw errors.conflict("mcp_too_many", "You can add up to 20 MCP servers.");
    case "failed": {
      const { code } = result;
      throw discoveryFailed(code);
    }
    default: {
      const unexpected: never = result;
      throw new Error(`Unexpected add result ${JSON.stringify(unexpected)}`);
    }
  }
}

export async function refreshMcpServerResponse(input: ServerRoute): Promise<Response> {
  const { request, userId } = input;
  const serverId = parseServerId(input.serverId);
  await guardWrite({ request, userId, reachesServer: true });
  const result = await refreshMcpServer(depsFor(userId), serverId);
  switch (result.status) {
    case "ok": {
      const { server, skippedTools } = result;
      return Response.json({ server, skippedTools });
    }
    case "not_found":
      throw errors.notFound();
    case "failed": {
      const { code } = result;
      throw discoveryFailed(code);
    }
    default: {
      const unexpected: never = result;
      throw new Error(`Unexpected refresh result ${JSON.stringify(unexpected)}`);
    }
  }
}

export async function reviewMcpToolResponse(input: ToolRoute): Promise<Response> {
  const { request, userId, name } = input;
  const serverId = parseServerId(input.serverId);
  await guardWrite({ request, userId, reachesServer: false });
  const { success, data } = reviewMcpToolInputSchema.safeParse(await readBody(request));
  if (!success) {
    throw errors.invalidInput("Approve the version shown, or switch the tool off.");
  }
  const result = await reviewMcpTool(depsFor(userId), { serverId, name, review: data });
  switch (result.status) {
    case "ok": {
      const { server } = result;
      return Response.json({ server });
    }
    case "not_found":
      throw errors.notFound();
    case "stale":
      throw errors.conflict(
        "mcp_tool_changed",
        "This tool changed since it was shown. Review it again.",
      );
    default: {
      const unexpected: never = result;
      throw new Error(`Unexpected review result ${JSON.stringify(unexpected)}`);
    }
  }
}

export async function removeMcpServerResponse(input: ServerRoute): Promise<Response> {
  const { request, userId } = input;
  const serverId = parseServerId(input.serverId);
  await guardWrite({ request, userId, reachesServer: false });
  if (!(await removeMcpServer(depsFor(userId), serverId))) {
    throw errors.notFound();
  }
  return new Response(null, { status: 204 });
}
