/**
 * Guarded page fetch (security section 9). Responsibility: fetch one public HTTPS resource for
 * ingestion without letting the URL reach private networks.
 * Public: createGuardedFetcher(options), type PageFetcher, type FetchedPage, FetchRefusedError;
 * checkedUrl and publicAddressOf are shared with the guarded MCP connection (guarded-http.ts).
 * Every hop: HTTPS only, no credentials in the URL, default port only, the name is resolved and
 * every address must be public, the connection goes to the checked address (no second lookup),
 * redirects are followed by hand and re-checked, and size, time and redirect counts are capped.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { isPublicAddress } from "./address-policy";

export const MAX_PAGE_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 10_000;

export type FetchedPage = { url: string; mediaType: string; bytes: Uint8Array };

export type PageFetcher = {
  readonly id: string;
  /** `signal` stops the fetch early (a cancelled run); the fetcher's own timeout always applies. */
  fetch(url: string, options?: { signal?: AbortSignal | undefined }): Promise<FetchedPage>;
};

/**
 * A refusal or failure the owner can read; never carries addresses or internal detail.
 * `refused`: the address is not allowed, trying again cannot help. `unavailable`: the page could
 * not be fetched this time, a retry may work. `status` is the HTTP status when the site answered
 * with one other than 200, so callers can tell a site that refuses automated access (401, 403,
 * 429) from one that is down; null otherwise.
 */
export class FetchRefusedError extends Error {
  readonly code = "fetch_refused";
  readonly kind: "refused" | "unavailable";
  readonly status: number | null;

  constructor(
    message: string,
    kind: "refused" | "unavailable" = "refused",
    status: number | null = null,
  ) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

export type Resolver = (hostname: string) => Promise<{ address: string; family: number }[]>;

export type HopResponse = {
  status: number;
  location: string | undefined;
  mediaType: string;
  body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
  abort: () => void;
};

export type Transport = (hop: {
  url: URL;
  address: string;
  family: number;
  signal: AbortSignal;
}) => Promise<HopResponse>;

const defaultResolver: Resolver = async (hostname) =>
  await dnsLookup(hostname, { all: true, order: "verbatim" });

/** Connects to the already checked address; the hostname is only used for TLS and the Host header. */
const httpsTransport: Transport = async ({ url, address, family, signal }) =>
  await new Promise((resolve, reject) => {
    const outgoing = request(
      url,
      {
        method: "GET",
        signal,
        headers: { accept: "text/html, text/plain, text/markdown, application/pdf" },
        lookup: (_hostname, _options, callback) => {
          callback(null, [{ address, family }]);
        },
      },
      (incoming) => {
        const { statusCode = 0, headers } = incoming;
        resolve({
          status: statusCode,
          location: headers.location,
          mediaType: (headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase() ?? "",
          body: incoming,
          abort: () => incoming.destroy(),
        });
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });

export function checkedUrl(raw: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw new FetchRefusedError("That is not a valid web address.");
  }
  const { protocol, username, password, port } = url;
  if (protocol !== "https:") {
    throw new FetchRefusedError("Only https:// addresses can be added.");
  }
  if (username !== "" || password !== "" || (port !== "" && port !== "443")) {
    throw new FetchRefusedError("Addresses with credentials or unusual ports are not allowed.");
  }
  return url;
}

export async function publicAddressOf(url: URL, resolve: Resolver) {
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const literalFamily = isIP(hostname);
  const addresses =
    literalFamily === 0
      ? await resolve(hostname).catch((error: unknown) => {
          // A resolver may refuse a name itself (the browser's allowed list); keep its reason.
          if (error instanceof FetchRefusedError) throw error;
          throw new FetchRefusedError("That address could not be found.", "unavailable");
        })
      : [{ address: hostname, family: literalFamily }];
  const [first] = addresses;
  if (first === undefined || !addresses.every(({ address }) => isPublicAddress(address))) {
    throw new FetchRefusedError("That address points to a private network and was refused.");
  }
  return first;
}

async function readCapped(response: HopResponse): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.byteLength;
    if (size > MAX_PAGE_BYTES) {
      response.abort();
      throw new FetchRefusedError("That page is larger than 10 MB.", "unavailable");
    }
    parts.push(part);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

async function fetchHops(input: {
  start: URL;
  resolve: Resolver;
  transport: Transport;
  signal: AbortSignal;
}): Promise<FetchedPage> {
  const { resolve, transport, signal } = input;
  let url = input.start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const { address, family } = await publicAddressOf(url, resolve);
    const response = await transport({ url, address, family, signal });
    const { status, location, mediaType } = response;
    if (status >= 300 && status < 400 && location !== undefined) {
      response.abort();
      url = checkedUrl(location, url);
      continue;
    }
    if (status !== 200) {
      response.abort();
      throw new FetchRefusedError(
        `The page answered with status ${status}.`,
        "unavailable",
        status,
      );
    }
    return { url: url.toString(), mediaType, bytes: await readCapped(response) };
  }
  throw new FetchRefusedError("That page redirects too many times.");
}

function failureMessage(timeout: AbortSignal, stop: AbortSignal | undefined): string {
  if (stop?.aborted === true) return "The page load was stopped.";
  return timeout.aborted ? "That page took too long to answer." : "That page could not be fetched.";
}

export function createGuardedFetcher(
  options: { resolve?: Resolver; transport?: Transport; timeoutMs?: number } = {},
): PageFetcher {
  const { resolve = defaultResolver, transport = httpsTransport, timeoutMs = TIMEOUT_MS } = options;
  return {
    id: "guarded-web",
    async fetch(raw, options = {}) {
      const { signal: stop } = options;
      const start = checkedUrl(raw);
      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = stop === undefined ? timeout : AbortSignal.any([timeout, stop]);
      try {
        return await fetchHops({ start, resolve, transport, signal });
      } catch (error) {
        if (error instanceof FetchRefusedError) {
          throw error;
        }
        throw new FetchRefusedError(failureMessage(timeout, stop), "unavailable");
      }
    },
  };
}
