import { describe, expect, it } from "vitest";
import { FetchRefusedError, type Resolver } from "./guarded-fetch";
import { createGuardedHttp, MAX_RESPONSE_BYTES, type HttpSend } from "./guarded-http";

const ORIGIN = "https://mcp.example.com";
const publicResolver: Resolver = () => Promise.resolve([{ address: "93.184.215.14", family: 4 }]);

function chunks(parts: Uint8Array[]): AsyncIterable<Uint8Array> {
  return {
    async *[Symbol.asyncIterator]() {
      for (const part of parts) {
        await Promise.resolve();
        yield part;
      }
    },
  };
}

function sender(parts: Uint8Array[], calls: string[] = []): HttpSend {
  return ({ url, method, body }) => {
    calls.push(`${method} ${url.toString()} ${body ?? ""}`);
    return Promise.resolve({
      status: 200,
      headers: [["content-type", "application/json"]],
      body: chunks(parts),
      abort: () => undefined,
    });
  };
}

function guarded(send: HttpSend, resolve: Resolver = publicResolver) {
  return createGuardedHttp({ origin: ORIGIN, signal: new AbortController().signal, resolve, send });
}

describe("guarded MCP connection", () => {
  it("posts the body to the checked origin and returns the answer", async () => {
    const calls: string[] = [];
    const fetch = guarded(sender([new TextEncoder().encode('{"ok":true}')], calls));

    const response = await fetch(`${ORIGIN}/mcp`, { method: "POST", body: '{"a":1}' });

    expect(await response.json()).toEqual({ ok: true });
    expect(calls).toEqual([`POST ${ORIGIN}/mcp {"a":1}`]);
  });

  it.each([
    ["another origin", "https://other.example.com/mcp"],
    ["plain http", "http://mcp.example.com/mcp"],
    ["an unusual port", "https://mcp.example.com:8443/mcp"],
  ])("refuses %s without connecting", async (_label, url) => {
    const calls: string[] = [];
    const fetch = guarded(sender([], calls));

    await expect(fetch(url)).rejects.toBeInstanceOf(FetchRefusedError);
    expect(calls).toEqual([]);
  });

  it("refuses a name with any private address", async () => {
    const calls: string[] = [];
    const resolve: Resolver = () =>
      Promise.resolve([
        { address: "93.184.215.14", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ]);

    await expect(guarded(sender([], calls), resolve)(`${ORIGIN}/mcp`)).rejects.toBeInstanceOf(
      FetchRefusedError,
    );
    expect(calls).toEqual([]);
  });

  it("stops reading an answer larger than the cap", async () => {
    const part = new Uint8Array(1024 * 1024);
    const fetch = guarded(sender([part, part, part]));

    const response = await fetch(`${ORIGIN}/mcp`);

    await expect(response.arrayBuffer()).rejects.toThrow();
    expect(MAX_RESPONSE_BYTES).toBe(2 * 1024 * 1024);
  });
});
