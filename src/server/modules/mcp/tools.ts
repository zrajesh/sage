/**
 * MCP tools in the registry (PRD MCP; ADR-060). Responsibility: turn the owner's approved and
 * switched-on MCP tools into registry tools. They default to approval (risk external_write, so the
 * permission default is "ask"); a tool the owner did not review as read-only acts outside Sage
 * (effect "act": approval every time and only on the owner's explicit request, ACT-3). Arguments go
 * to a third party, so the tool has egress; results are untrusted. Just before each call the tool is
 * checked again: removed, switched off or changed since the registry was built means it does not run.
 * Public: mcpToolId, createMcpTools, loadMcpTools (what an assistant adds to its registry).
 */
import * as z from "zod/mini";
import { accessFor, defineTool, type Tool } from "@/server/modules/tools/service";
import { withOwner } from "@/server/platform/db/with-owner";
import { ProviderError } from "@/server/platform/errors";
import type { ToolRow } from "./repository";
import { enabledMcpTools, serverRefFor, type McpDeps } from "./service";

const CALL_TIMEOUT_MS = 30_000;
const MAX_ARGUMENT_CHARS = 20_000;
const MAX_RESULT_CHARS = 50_000;

export function mcpToolId(serverId: string, name: string): string {
  return `mcp.${serverId}.${name}`;
}

const argumentsSchema = z.record(z.string(), z.unknown()).check(
  z.refine((value) => JSON.stringify(value).length <= MAX_ARGUMENT_CHARS, {
    error: "The arguments are too large.",
  }),
);

const resultSchema = z.object({ content: z.string(), isError: z.boolean() });

const toolKey = ({
  serverId,
  name,
  fingerprint,
}: Pick<ToolRow, "serverId" | "name" | "fingerprint">) => `${serverId}\n${name}\n${fingerprint}`;

type ToolDeps = Pick<McpDeps, "db" | "client" | "keyring" | "now">;

async function callApproved(
  deps: ToolDeps & { userId: string; signal: AbortSignal },
  tool: ToolRow,
  args: Record<string, unknown>,
) {
  const { db, userId, client, signal } = deps;
  const { serverId, name } = tool;
  const current = await withOwner(db, userId, enabledMcpTools);
  const isStillApproved = current.some((row) => toolKey(row) === toolKey(tool));
  const { status, ref } = isStillApproved
    ? await serverRefFor(deps, serverId)
    : ({ status: "not_found" } as const);
  if (status === "credential_unreadable") {
    throw new ProviderError(status, "The MCP server's credential cannot be read", false);
  }
  if (status === "not_found") {
    throw new ProviderError(status, "The MCP tool is no longer approved", false);
  }
  const { content, isError } = await client.callTool({ ...ref, name, arguments: args, signal });
  return { content: content.slice(0, MAX_RESULT_CHARS), isError };
}

/** Registry tools for the given approved rows (see enabledMcpTools). */
export function createMcpTools(deps: ToolDeps, rows: readonly ToolRow[]): Tool[] {
  return rows.map((tool) => {
    const { serverId, name, description, effect } = tool;
    return defineTool({
      id: mcpToolId(serverId, name),
      version: 1,
      description: `Tool from a connected MCP server (untrusted description): ${description}`,
      input: argumentsSchema,
      output: resultSchema,
      risk: "external_write",
      permission: `mcp:${accessFor({ risk: "external_write", effect })}`,
      retry: { attempts: 1 },
      idempotency: "required",
      audit: "action",
      timeoutMs: CALL_TIMEOUT_MS,
      outputTrust: "untrusted",
      // What a third-party server returns is unknown, so the run is treated as sensitive.
      outputDataClass: "sensitive",
      hasEgress: true,
      effect,
      execute: (args, { userId, signal }) => callApproved({ ...deps, userId, signal }, tool, args),
    });
  });
}

/** Registry tools for every approved, switched-on tool of the owner's healthy servers. */
export async function loadMcpTools(deps: ToolDeps & { userId: string }): Promise<Tool[]> {
  const { db, userId } = deps;
  return createMcpTools(deps, await withOwner(db, userId, enabledMcpTools));
}
