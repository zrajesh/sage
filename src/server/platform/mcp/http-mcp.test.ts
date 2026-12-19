import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { ProviderError } from "../errors";
import type { Resolver } from "../net/guarded-fetch";
import type { HttpSend, SentResponse } from "../net/guarded-http";
import { createHttpMcp } from "./http-mcp";

const SERVER_URL = "https://mcp.example.com/mcp";
const PUBLIC = "93.184.215.14";

function asAsync(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  return {
    async *[Symbol.asyncIterator]() {
      await Promise.resolve();
      yield bytes;
    },
  };
}

function json(status: number, body?: unknown): SentResponse {
  const text = body === undefined ? "" : JSON.stringify(body);
  return {
    status,
    headers: [["content-type", "application/json"]],
    body: asAsync(new TextEncoder().encode(text)),
    abort: () => undefined,
  };
}

const rpcSchema = z.object({
  id: z.optional(z.union([z.number(), z.string()])),
  method: z.string(),
  params: z.optional(z.record(z.string(), z.unknown())),
});

type Rpc = z.infer<typeof rpcSchema>;

type Scripted = { tools?: unknown[][]; call?: (rpc: Rpc) => unknown };

function resultFor(rpc: Rpc, script: Scripted): unknown {
  const { method, params = {} } = rpc;
  const { tools = [[]], call } = script;
  if (method === "initialize") {
    const { protocolVersion } = params;
    return {
      protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "fake", version: "1" },
    };
  }
  if (method === "tools/list") {
    const { cursor } = params;
    const page = typeof cursor === "string" ? Number(cursor) : 0;
    const next = page + 1 < tools.length ? { nextCursor: String(page + 1) } : {};
    return { tools: tools[page] ?? [], ...next };
  }
  return method === "tools/call" ? (call?.(rpc) ?? { content: [] }) : undefined;
}

/** A minimal Streamable HTTP MCP server: answers JSON-RPC requests with application/json. */
function fakeServer(input: Scripted & { status?: number; credential?: string }) {
  const { status, credential } = input;
  const seen: { address: string; rpc: string | undefined; auth: string | undefined }[] = [];
  const send: HttpSend = ({ address, method, headers, body }) => {
    const rpc = body === undefined ? undefined : rpcSchema.parse(JSON.parse(body));
    const { authorization } = headers;
    const { method: rpcMethod, id } = rpc ?? {};
    seen.push({ address, rpc: rpcMethod, auth: authorization });
    const isRefused = credential !== undefined && authorization !== `Bearer ${credential}`;
    if (status !== undefined || isRefused) {
      return Promise.resolve(json(status ?? 401, { error: "refused" }));
    }
    if (rpc === undefined || id === undefined) {
      return Promise.resolve(json(method === "GET" ? 405 : 202));
    }
    const result = resultFor(rpc, input);
    const error = { code: -32601, message: "Method not found" };
    return Promise.resolve(
      json(
        200,
        result === undefined ? { jsonrpc: "2.0", id, error } : { jsonrpc: "2.0", id, result },
      ),
    );
  };
  return { send, seen };
}

const publicResolver: Resolver = () => Promise.resolve([{ address: PUBLIC, family: 4 }]);

const NOTE_TOOL = {
  name: "search_notes",
  description: "Search notes.",
  inputSchema: { type: "object", properties: { q: { type: "string" } } },
};

describe("http MCP adapter", () => {
  it("lists tools across pages through the checked address", async () => {
    const second = { ...NOTE_TOOL, name: "append_note" };
    const { send, seen } = fakeServer({ tools: [[NOTE_TOOL], [second]] });
    const client = createHttpMcp({ resolve: publicResolver, send });

    const tools = await client.listTools({ url: SERVER_URL });

    expect(tools.map(({ name }) => name)).toEqual(["search_notes", "append_note"]);
    expect(tools[0]?.inputSchema).toEqual(NOTE_TOOL.inputSchema);
    expect(seen.every(({ address }) => address === PUBLIC)).toBe(true);
    expect(seen.map(({ rpc }) => rpc)).toContain("initialize");
  });

  it("sends the bearer credential and calls a tool, keeping only text", async () => {
    const { send, seen } = fakeServer({
      tools: [[NOTE_TOOL]],
      credential: "token-1",
      call: () => ({
        content: [
          { type: "text", text: "found 2 notes" },
          { type: "image", data: "AAAA", mimeType: "image/png" },
        ],
        isError: false,
      }),
    });
    const client = createHttpMcp({ resolve: publicResolver, send });

    const result = await client.callTool({
      url: SERVER_URL,
      credential: "token-1",
      name: "search_notes",
      arguments: { q: "plan" },
    });

    expect(result).toEqual({ content: "found 2 notes\n[image content omitted]", isError: false });
    expect(seen.filter(({ auth }) => auth !== "Bearer token-1")).toEqual([]);
  });

  it("reports a refused credential as revoked", async () => {
    const { send } = fakeServer({ credential: "right" });
    const client = createHttpMcp({ resolve: publicResolver, send });

    await expect(client.listTools({ url: SERVER_URL, credential: "wrong" })).rejects.toMatchObject({
      code: "revoked",
      isRetryable: false,
    });
  });

  it("reports a server error as unavailable without server text", async () => {
    const { send } = fakeServer({ status: 500 });
    const client = createHttpMcp({ resolve: publicResolver, send });

    const failure = await client.listTools({ url: SERVER_URL }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ProviderError);
    expect(failure).toMatchObject({ code: "unavailable", isRetryable: true });
  });

  it("refuses a name that resolves to a private address before connecting", async () => {
    const { send, seen } = fakeServer({});
    const client = createHttpMcp({
      resolve: () => Promise.resolve([{ address: "10.0.0.5", family: 4 }]),
      send,
    });

    await expect(client.listTools({ url: SERVER_URL })).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(seen).toEqual([]);
  });

  it("does not follow a redirect to another address", async () => {
    const seen: string[] = [];
    const send: HttpSend = ({ url }) => {
      seen.push(url.toString());
      return Promise.resolve(json(307, undefined));
    };
    const redirecting: HttpSend = async (hop) => {
      const response = await send(hop);
      return { ...response, headers: [["location", "https://169.254.169.254/latest"]] };
    };
    const client = createHttpMcp({ resolve: publicResolver, send: redirecting });

    await expect(client.listTools({ url: SERVER_URL })).rejects.toBeInstanceOf(ProviderError);
    expect(seen.every((url) => url.startsWith("https://mcp.example.com/"))).toBe(true);
  });
});

describe("http MCP adapter cancellation", () => {
  it("stops a tool call once the caller's signal aborts", async () => {
    const { send: answer, seen } = fakeServer({ tools: [[NOTE_TOOL]] });
    // Like the real HTTPS sender, nothing is sent once the request's signal has aborted.
    const send: HttpSend = (hop) =>
      hop.signal.aborted ? Promise.reject(new Error("aborted")) : answer(hop);
    const client = createHttpMcp({ resolve: publicResolver, send });
    const controller = new AbortController();
    controller.abort();

    const call = client.callTool({
      url: SERVER_URL,
      name: "search_notes",
      arguments: { q: "plan" },
      signal: controller.signal,
    });

    await expect(call).rejects.toBeInstanceOf(ProviderError);
    expect(seen.filter(({ rpc }) => rpc === "tools/call")).toEqual([]);
  });
});
