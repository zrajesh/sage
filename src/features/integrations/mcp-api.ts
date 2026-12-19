/**
 * MCP server API calls from the browser, with validated responses (design 04 section 16).
 * Writes answer the updated server, or the server's own message when it refused.
 * Public: fetchMcpServers, addMcpServer, refreshMcpServer, reviewMcpTool, removeMcpServer,
 * type McpWrite.
 */
import {
  mcpServerListSchema,
  mcpServerResultSchema,
  type AddMcpServerInput,
  type McpServerSummary,
  type ReviewMcpToolInput,
} from "@/contracts/mcp";
import * as z from "zod/mini";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson } from "@/features/shell/load-result";

const BASE = "/api/v1/integrations/mcp/servers";
const UNREACHABLE = "Sage could not be reached. Try again.";

export type McpWrite =
  | { kind: "saved"; server: McpServerSummary; skippedTools: number }
  | { kind: "failed"; message: string };

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

async function writeOf(request: Promise<Response>): Promise<McpWrite> {
  const response = await request.catch(() => undefined);
  if (response === undefined) return { kind: "failed", message: UNREACHABLE };
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const { success, data } = errorSchema.safeParse(body);
    return { kind: "failed", message: success ? data.error.message : UNREACHABLE };
  }
  const { success, data } = mcpServerResultSchema.safeParse(body);
  if (!success) return { kind: "failed", message: UNREACHABLE };
  const { server, skippedTools = 0 } = data;
  return { kind: "saved", server, skippedTools };
}

const serverUrl = (id: string) => `${BASE}/${encodeURIComponent(id)}`;
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export async function fetchMcpServers() {
  return await loadJson(BASE, mcpServerListSchema);
}

export async function addMcpServer(input: AddMcpServerInput): Promise<McpWrite> {
  return await writeOf(apiFetch(BASE, json("POST", input)));
}

export async function refreshMcpServer(id: string): Promise<McpWrite> {
  return await writeOf(apiFetch(`${serverUrl(id)}/refresh`, { method: "POST" }));
}

export async function reviewMcpTool(
  id: string,
  name: string,
  review: ReviewMcpToolInput,
): Promise<McpWrite> {
  const url = `${serverUrl(id)}/tools/${encodeURIComponent(name)}`;
  return await writeOf(apiFetch(url, json("PUT", review)));
}

/** True when the server is gone (removed now or already). */
export async function removeMcpServer(id: string): Promise<boolean> {
  const response = await apiFetch(serverUrl(id), { method: "DELETE" }).catch(() => undefined);
  const { status = 0 } = response ?? {};
  return status === 204 || status === 404;
}
