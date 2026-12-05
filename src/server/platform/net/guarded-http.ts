/**
 * Guarded HTTP connection for a remote MCP server (security sections 4 item 8 and 9). Responsibility:
 * a fetch function for the MCP client SDK that only reaches one public HTTPS origin.
 * Public: createGuardedHttp(options), type HttpSend, type SentResponse, MAX_RESPONSE_BYTES.
 * Every request: HTTPS only, no credentials in the URL, default port only, same origin as the
 * server the owner added, the name is resolved and every address must be public, and the
 * connection goes to the checked address (no second lookup). Redirects are never followed here
 * (a redirect reaches the SDK as a response, and any new URL comes back through these checks),
 * answers are capped in size and every request shares one deadline.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { request } from "node:https";
import { FetchRefusedError, checkedUrl, publicAddressOf, type Resolver } from "./guarded-fetch";

export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export type SentResponse = {
  status: number;
  headers: [string, string][];
  body: AsyncIterable<Uint8Array>;
  abort: () => void;
};

export type HttpSend = (hop: {
  url: URL;
  address: string;
  family: number;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
  signal: AbortSignal;
}) => Promise<SentResponse>;

type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;

const defaultResolver: Resolver = async (hostname) =>
  await dnsLookup(hostname, { all: true, order: "verbatim" });

/** Connects to the already checked address; the hostname is only used for TLS and the Host header. */
const httpsSend: HttpSend = async (hop) =>
  await new Promise((resolve, reject) => {
    const { url, address, family, method, headers, body, signal } = hop;
    const outgoing = request(
      url,
      {
        method,
        headers,
        signal,
        lookup: (_hostname, _options, callback) => {
          callback(null, [{ address, family }]);
        },
      },
      (incoming) => {
        const { statusCode = 0, rawHeaders } = incoming;
        const pairs: [string, string][] = [];
        for (let index = 0; index + 1 < rawHeaders.length; index += 2) {
          pairs.push([rawHeaders[index] ?? "", rawHeaders[index + 1] ?? ""]);
        }
        resolve({
          status: statusCode,
          headers: pairs,
          body: incoming,
          abort: () => incoming.destroy(),
        });
      },
    );
    outgoing.on("error", reject);
    if (body !== undefined) {
      outgoing.write(body);
    }
    outgoing.end();
  });

async function* capped(response: SentResponse, maxBytes: number): AsyncGenerator<Uint8Array, void> {
  const { body, abort } = response;
  let size = 0;
  for await (const part of body) {
    size += part.byteLength;
    if (size > maxBytes) {
      abort();
      throw new FetchRefusedError("The server's answer is too large.", "unavailable");
    }
    yield new Uint8Array(part);
  }
}

function cappedStream(response: SentResponse): ReadableStream<Uint8Array> {
  const source = capped(response, MAX_RESPONSE_BYTES);
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await source.next();
      if (done === true) {
        controller.close();
        return;
      }
      controller.enqueue(value);
    },
    async cancel() {
      response.abort();
      await source.return(undefined);
    },
  });
}

function requestBody(body: RequestInit["body"]): string | undefined {
  if (body === undefined || body === null) {
    return undefined;
  }
  if (typeof body !== "string") {
    throw new FetchRefusedError("Only text request bodies are sent to MCP servers.");
  }
  return body;
}

function toResponse(response: SentResponse, method: string): Response {
  const { status, headers } = response;
  if (status < 200 || status > 599) {
    response.abort();
    throw new FetchRefusedError(`The server answered with status ${status}.`, "unavailable");
  }
  const hasNoBody = status === 204 || status === 304 || method === "HEAD";
  if (hasNoBody) {
    response.abort();
  }
  return new Response(hasNoBody ? null : cappedStream(response), {
    status,
    headers: new Headers(headers),
  });
}

/**
 * A fetch function bound to one server origin. `onStatus` sees every HTTP status, so the caller can
 * tell a refused credential (401, 403) from an outage without reading SDK error messages.
 */
export function createGuardedHttp(options: {
  origin: string;
  signal: AbortSignal;
  resolve?: Resolver | undefined;
  send?: HttpSend | undefined;
  onStatus?: (status: number) => void;
}): FetchLike {
  const { origin, signal, resolve = defaultResolver, send = httpsSend, onStatus } = options;
  return async (input, init = {}) => {
    const url = checkedUrl(input.toString());
    if (url.origin !== origin) {
      throw new FetchRefusedError("The MCP server tried to send Sage to another address.");
    }
    const { address, family } = await publicAddressOf(url, resolve);
    const { method: rawMethod = "GET", signal: callerSignal, headers, body } = init;
    const method = rawMethod.toUpperCase();
    const signals = callerSignal === undefined || callerSignal === null ? [] : [callerSignal];
    const response = await send({
      url,
      address,
      family,
      method,
      headers: Object.fromEntries(new Headers(headers).entries()),
      body: requestBody(body),
      signal: AbortSignal.any([signal, ...signals]),
    });
    onStatus?.(response.status);
    return toResponse(response, method);
  };
}
