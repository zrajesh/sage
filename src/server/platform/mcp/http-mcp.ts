/**
 * Real MCP client adapter (PRD MCP; ADR-060, ADR-061). Responsibility: list and call the tools of a
 * remote MCP server with the official client SDK over the Streamable HTTP transport, through the
 * guarded connection (public HTTPS address checked on every request, same origin only, capped
 * answers, one deadline per operation). Each operation opens a session, does its work and closes
 * it, so no connection outlives a request. Public: createHttpMcp(options).
 * Failures become ProviderError: "revoked" when the server refused the credential (401 or 403),
 * "rejected" when the server answered the request with a protocol error, and "unavailable"
 * (retryable) for everything else. Messages never carry server text.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { ProviderError } from "../errors";
import type { Resolver } from "../net/guarded-fetch";
import { createGuardedHttp, type HttpSend } from "../net/guarded-http";
import type { McpClient, McpServerRef, McpToolDescriptor } from "./types";

const LIST_TIMEOUT_MS = 15_000;
const CALL_TIMEOUT_MS = 30_000;
const MAX_PAGES = 10;
/** More than the service keeps (100), so it can count what it skipped. */
const MAX_LISTED_TOOLS = 200;
const CLIENT_INFO = { name: "sage", version: "1.0.0" };

type Options = { resolve?: Resolver; send?: HttpSend };

type ContentBlock = { type: string; text?: unknown };

function isUnauthorized(status: number): boolean {
  return status === 401 || status === 403;
}

function classify(error: unknown, statuses: readonly number[]): ProviderError {
  if (statuses.some(isUnauthorized)) {
    return new ProviderError("revoked", "The MCP server refused the credentials", false);
  }
  const hasProtocolCode =
    error instanceof Error && "code" in error && typeof error.code === "number";
  if (hasProtocolCode) {
    return new ProviderError("rejected", "The MCP server rejected the request", false);
  }
  return new ProviderError("unavailable", "The MCP server could not be reached", true);
}

/** Opens a session, runs the work and always closes the session. */
async function inSession<T>(
  input: {
    ref: McpServerRef;
    timeoutMs: number;
    options: Options;
    signal?: AbortSignal | undefined;
  },
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const { ref, timeoutMs, options, signal } = input;
  const deadline = AbortSignal.timeout(timeoutMs);
  const { url, credential } = ref;
  const { resolve, send } = options;
  const statuses: number[] = [];
  const endpoint = new URL(url);
  const fetch = createGuardedHttp({
    origin: endpoint.origin,
    signal: signal === undefined ? deadline : AbortSignal.any([deadline, signal]),
    resolve,
    send,
    onStatus: (status) => statuses.push(status),
  });
  const headers: Record<string, string> =
    credential === undefined ? {} : { authorization: `Bearer ${credential}` };
  const transport = new StreamableHTTPClientTransport(endpoint, {
    fetch,
    requestInit: { headers, redirect: "manual" },
    reconnectionOptions: {
      maxRetries: 0,
      initialReconnectionDelay: 1000,
      maxReconnectionDelay: 1000,
      reconnectionDelayGrowFactor: 1,
    },
  });
  const client = new Client(CLIENT_INFO);
  try {
    await client.connect(transport);
    return await work(client);
  } catch (error) {
    throw classify(error, statuses);
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function listAll(client: Client): Promise<McpToolDescriptor[]> {
  const found: McpToolDescriptor[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES && found.length < MAX_LISTED_TOOLS; page += 1) {
    const { tools, nextCursor } = await client.listTools(cursor === undefined ? {} : { cursor });
    for (const { name, description = "", inputSchema } of tools) {
      found.push({ name, description, inputSchema });
    }
    if (nextCursor === undefined) {
      break;
    }
    cursor = nextCursor;
  }
  return found.slice(0, MAX_LISTED_TOOLS);
}

/** Text blocks are kept; other kinds are named, never passed on as raw data. */
function textOf(content: readonly ContentBlock[], structured: unknown): string {
  const parts = content.map((block) => {
    const { type, text } = block;
    return type === "text" && typeof text === "string" ? text : `[${type} content omitted]`;
  });
  if (parts.length === 0 && structured !== undefined) {
    return JSON.stringify(structured);
  }
  return parts.join("\n");
}

export function createHttpMcp(options: Options = {}): McpClient {
  return {
    id: "http-mcp",
    listTools: async (ref) =>
      await inSession({ ref, timeoutMs: LIST_TIMEOUT_MS, options }, listAll),
    callTool: async (input) => {
      const { name, arguments: args, signal, ...ref } = input;
      const session = { ref, timeoutMs: CALL_TIMEOUT_MS, options, signal };
      return await inSession(session, async (client) => {
        const result = await client.callTool({ name, arguments: args });
        const { content, structuredContent, isError = false } = result;
        return { content: textOf(content, structuredContent), isError };
      });
    },
  };
}
