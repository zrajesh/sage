import { describe, expect, it } from "vitest";
import { isPublicAddress } from "./address-policy";
import {
  createGuardedFetcher,
  FetchRefusedError,
  type HopResponse,
  type Resolver,
  type Transport,
} from "./guarded-fetch";

const PUBLIC = "93.184.215.14";

function page(body: string, extra: Partial<HopResponse> = {}): HopResponse {
  return {
    status: 200,
    location: undefined,
    mediaType: "text/html",
    body: [new TextEncoder().encode(body)],
    abort: () => undefined,
    ...extra,
  };
}

function setup(input: { names: Record<string, string[]>; responses: HopResponse[] }) {
  const { names, responses } = input;
  const connected: { host: string; address: string }[] = [];
  const resolve: Resolver = (hostname) => {
    const found = names[hostname];
    if (found === undefined) {
      return Promise.reject(new Error("ENOTFOUND"));
    }
    return Promise.resolve(
      found.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
    );
  };
  const transport: Transport = ({ url, address }) => {
    connected.push({ host: url.hostname, address });
    const next = responses.shift();
    return next === undefined
      ? Promise.reject(new Error("no response scripted"))
      : Promise.resolve(next);
  };
  return { fetcher: createGuardedFetcher({ resolve, transport }), connected };
}

describe("public address policy", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.9",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "64:ff9b::a9fe:a9fe",
    "::127.0.0.1",
    "::7f00:1",
    "::ffff:0:7f00:1",
    "64:ff9b:1::a9fe:a9fe",
    "64:ff9b::169.254.169.254",
    "64:ff9b:0:0:0:0:127.0.0.1",
    "64:FF9B:0:0:0:0:10.0.0.1",
    "0:0:0:0:0:ffff:127.0.0.1",
    "0:0:0:0:0:ffff:192.168.1.1",
    "::ffff:0:127.0.0.1",
    "not-an-ip",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([PUBLIC, "1.1.1.1", "2606:4700:4700::1111", "::ffff:1.1.1.1", "64:ff9b:0:0:0:0:1.1.1.1"])(
    "allows %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

describe("guarded fetch", () => {
  it("fetches a public https page and connects to the checked address", async () => {
    const { fetcher, connected } = setup({
      names: { "docs.example": [PUBLIC] },
      responses: [page("<h1>Hi</h1>")],
    });
    const { mediaType, bytes } = await fetcher.fetch("https://docs.example/a");
    expect(mediaType).toBe("text/html");
    expect(new TextDecoder().decode(bytes)).toBe("<h1>Hi</h1>");
    expect(connected).toEqual([{ host: "docs.example", address: PUBLIC }]);
  });

  it.each([
    ["http://docs.example/", "Only https"],
    ["file:///etc/passwd", "Only https"],
    ["https://user:pw@docs.example/", "credentials"],
    ["https://docs.example:8443/", "unusual ports"],
    ["https://127.0.0.1/", "private network"],
    ["https://[::1]/", "private network"],
    ["https://internal.example/", "private network"],
    ["https://split.example/", "private network"],
    ["https://missing.example/", "could not be found"],
    ["nonsense", "not a valid"],
  ])("refuses %s", async (url, message) => {
    const { fetcher, connected } = setup({
      names: {
        "docs.example": [PUBLIC],
        "internal.example": ["10.0.0.5"],
        "split.example": [PUBLIC, "127.0.0.1"],
      },
      responses: [page("never")],
    });
    await expect(fetcher.fetch(url)).rejects.toThrow(message);
    expect(connected).toEqual([]);
  });
});

describe("guarded fetch redirects and limits", () => {
  it("re-checks every redirect and refuses one into a private network", async () => {
    const { fetcher, connected } = setup({
      names: { "docs.example": [PUBLIC], "metadata.example": ["169.254.169.254"] },
      responses: [page("", { status: 302, location: "https://metadata.example/latest" })],
    });
    await expect(fetcher.fetch("https://docs.example/")).rejects.toThrow("private network");
    expect(connected).toHaveLength(1);
  });

  it("refuses a redirect to plain http and stops after three redirects", async () => {
    const downgrade = setup({
      names: { "docs.example": [PUBLIC] },
      responses: [page("", { status: 301, location: "http://docs.example/" })],
    });
    await expect(downgrade.fetcher.fetch("https://docs.example/")).rejects.toThrow("Only https");
    const { fetcher, connected } = setup({
      names: { "docs.example": [PUBLIC] },
      responses: Array.from({ length: 5 }, () => page("", { status: 302, location: "/again" })),
    });
    await expect(fetcher.fetch("https://docs.example/")).rejects.toThrow("too many");
    expect(connected).toHaveLength(4);
  });

  it("stops reading past 10 MB and reports error statuses", async () => {
    let isAborted = false;
    const huge: HopResponse = {
      ...page(""),
      body: Array.from({ length: 11 }, () => new Uint8Array(1024 * 1024)),
      abort: () => {
        isAborted = true;
      },
    };
    const big = setup({ names: { "docs.example": [PUBLIC] }, responses: [huge] });
    await expect(big.fetcher.fetch("https://docs.example/")).rejects.toThrow("larger than 10 MB");
    expect(isAborted).toBe(true);
    const missing = setup({
      names: { "docs.example": [PUBLIC] },
      responses: [page("", { status: 404 })],
    });
    await expect(missing.fetcher.fetch("https://docs.example/")).rejects.toThrow("status 404");
  });

  it("turns transport failures into a safe refusal", async () => {
    const fetcher = createGuardedFetcher({
      resolve: () => Promise.resolve([{ address: PUBLIC, family: 4 }]),
      transport: () => Promise.reject(new Error("connect ECONNREFUSED 93.184.215.14:443")),
    });
    const failure = await fetcher.fetch("https://docs.example/").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(FetchRefusedError);
    expect(String(failure)).not.toContain("93.184");
  });

  it("stops when the caller's signal aborts, before its own timeout", async () => {
    const fetcher = createGuardedFetcher({
      resolve: () => Promise.resolve([{ address: PUBLIC, family: 4 }]),
      transport: ({ signal }) =>
        new Promise((_resolve, reject) => {
          if (signal.aborted) reject(new Error("aborted"));
          signal.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    });
    const controller = new AbortController();
    const pending = fetcher.fetch("https://docs.example/", { signal: controller.signal });
    setTimeout(() => {
      controller.abort();
    }, 10);
    await expect(pending).rejects.toThrow("The page load was stopped.");
  });
});
