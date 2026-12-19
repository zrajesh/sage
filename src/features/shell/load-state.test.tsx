import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { loadJson, resultValue, type LoadFailure } from "./load-result";
import { LoadView, RefreshFailure, RefreshIndicator } from "./load-view";
import {
  initialView,
  loadedValue,
  settleView,
  useInitialLoad,
  withChanges,
  type LoadView as View,
} from "./use-load";

const failure: LoadFailure = { kind: "failed", requestId: "req_0123", status: 500 };
const loaded: View<string[]> = { kind: "loaded", value: ["a"], isRefreshing: false, failure: null };
const noop = () => undefined;

const render = (view: View<string[]>) =>
  renderToStaticMarkup(
    <LoadView view={view} what="memories" onRetry={noop} placeholder={<p>placeholder</p>}>
      {(items) => (items.length === 0 ? <p>Nothing yet</p> : <ul>{items.join(",")}</ul>)}
    </LoadView>,
  );

describe("LoadView data states", () => {
  it("loading shows the placeholder and no content", () => {
    expect(render({ kind: "loading" })).toBe("<p>placeholder</p>");
  });

  it("error shows the plain cause, the request ID and Retry", () => {
    const html = render({ kind: "failed", failure });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Could not load memories.");
    expect(html).toContain("req_0123");
    expect(html).toContain("Retry");
  });

  it("error without a request ID (Sage unreachable) still offers Retry", () => {
    const html = render({ kind: "failed", failure: { ...failure, requestId: null } });
    expect(html).not.toContain("Request ID");
    expect(html).toContain("Retry");
  });

  it("empty and data states come from the caller", () => {
    expect(render({ ...loaded, value: [] })).toContain("Nothing yet");
    expect(render(loaded)).toContain("<ul>a</ul>");
  });

  it("refreshing keeps the content, marks it busy and shows the header spinner", () => {
    const refreshing: View<string[]> = { ...loaded, isRefreshing: true };
    expect(render(refreshing)).toContain("<ul>a</ul>");
    expect(render(refreshing)).toContain('aria-busy="true"');
    expect(renderToStaticMarkup(<RefreshIndicator view={refreshing} />)).toContain("Updating");
    expect(renderToStaticMarkup(<RefreshIndicator view={loaded} />)).not.toContain("Updating");
  });

  it("a failed refresh warns over the content instead of hiding it", () => {
    const stale: View<string[]> = { ...loaded, failure };
    const html = render(stale);
    expect(html).toContain("<ul>a</ul>");
    expect(html).toContain("What you see may be out of date.");
    expect(html).toContain("req_0123");
    const alone = renderToStaticMarkup(
      <RefreshFailure view={stale} what="this document" onRetry={noop} />,
    );
    expect(alone).toContain("Could not refresh this document.");
    expect(renderToStaticMarkup(<RefreshFailure view={loaded} what="x" onRetry={noop} />)).toBe("");
  });
});

describe("settleView", () => {
  it("a first failure is an error state", () => {
    expect(settleView({ kind: "loading" }, failure)).toEqual({ kind: "failed", failure });
  });

  it("a failure after data keeps the data with the failure on top", () => {
    const refreshing: View<string[]> = { ...loaded, isRefreshing: true };
    expect(settleView(refreshing, failure)).toEqual({ ...loaded, failure });
  });

  it("fresh data clears an earlier failure", () => {
    const next = settleView({ ...loaded, failure }, { kind: "loaded", value: ["b"] });
    expect(next).toEqual({ ...loaded, value: ["b"] });
    expect(loadedValue(next)).toEqual(["b"]);
    expect(loadedValue({ kind: "failed", failure })).toBeUndefined();
  });
});

describe("withChanges", () => {
  const withoutB = (items: string[]) => items.filter((item) => item !== "b");

  it("an answer for a request made before a dismissal does not bring the item back", () => {
    expect(withChanges({ kind: "loaded", value: ["a", "b", "c"] }, [withoutB])).toEqual({
      kind: "loaded",
      value: ["a", "c"],
    });
  });

  it("applies the changes in order and leaves a failure untouched", () => {
    const append = (items: string[]) => [...items, "d"];
    expect(withChanges({ kind: "loaded", value: ["b"] }, [append, withoutB])).toEqual({
      kind: "loaded",
      value: ["d"],
    });
    expect(withChanges<string[]>(failure, [withoutB])).toBe(failure);
  });
});

describe("rate-limited loads", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const schema = z.object({ items: z.array(z.string()) });
  const limited = (body: string) => {
    const headers = { "x-request-id": "req_9", "retry-after": "900" };
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(body, { status: 429, headers })));
  };

  it("keeps the server's message on a 429 and the error block says when to try again", async () => {
    const message = "GitHub is limiting requests. Try again in 15 minutes.";
    limited(JSON.stringify({ error: { code: "rate_limited", message, requestId: "req_9" } }));
    const result = await loadJson("/api/v1/integrations/github/repositories", schema);
    expect(result).toEqual({
      kind: "failed",
      requestId: "req_9",
      status: 429,
      limitMessage: message,
    });
    if (result.kind !== "failed") throw new Error("expected a failure");
    expect(render({ kind: "failed", failure: result })).toContain(
      `Could not load memories. ${message}`,
    );
  });

  it("falls back to the plain cause when the 429 body is unreadable", async () => {
    limited("not json");
    expect(await loadJson("/api/v1/things", schema)).toEqual({
      kind: "failed",
      requestId: "req_9",
      status: 429,
    });
  });
});

describe("loadJson", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const schema = z.pipe(
    z.object({ items: z.array(z.string()) }),
    z.transform(({ items }) => items),
  );
  const answer = (body: string, init: ResponseInit) => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(body, init)));
  };

  it("returns the validated value", async () => {
    answer('{"items":["x"]}', { status: 200, headers: { "x-request-id": "req_1" } });
    expect(resultValue(await loadJson("/api/v1/things", schema))).toEqual(["x"]);
  });

  it("keeps the request ID and status of an error answer", async () => {
    answer('{"error":{}}', { status: 503, headers: { "x-request-id": "req_2" } });
    expect(await loadJson("/api/v1/things", schema)).toEqual({
      kind: "failed",
      requestId: "req_2",
      status: 503,
    });
  });

  it("treats an unexpected body as a failure, not as data", async () => {
    answer("<html>", { status: 200, headers: { "x-request-id": "req_3" } });
    expect(await loadJson("/api/v1/things", schema)).toEqual({
      kind: "failed",
      requestId: "req_3",
      status: null,
    });
  });

  it("reports an unreachable server without a request ID", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));
    expect(await loadJson("/api/v1/things", schema)).toEqual({
      kind: "failed",
      requestId: null,
      status: null,
    });
  });
});

describe("server-loaded first data", () => {
  function Screen(props: { initial: string[] | undefined; isEnabled?: boolean }) {
    const { initial, isEnabled = true } = props;
    const load = () => Promise.resolve({ kind: "loaded" as const, value: ["from browser"] });
    const { view } = useInitialLoad(load, initial, { delayMs: 200, isEnabled });
    return (
      <LoadView view={view} what="projects" onRetry={noop} placeholder={<p>placeholder</p>}>
        {(items) => <ul>{items.join(",")}</ul>}
      </LoadView>
    );
  }

  it("the first view is the server's data, so the first paint shows it", () => {
    expect(initialView(["a"])).toEqual(loaded);
    expect(renderToStaticMarkup(<Screen initial={["a"]} />)).toBe(
      '<div class="flex flex-col gap-3"><ul>a</ul></div>',
    );
  });

  it("a debounced or hidden surface still starts from the server's data", () => {
    expect(renderToStaticMarkup(<Screen initial={["a"]} isEnabled={false} />)).toBe(
      '<div class="flex flex-col gap-3"><ul>a</ul></div>',
    );
  });

  it("without server data the screen starts loading in the browser", () => {
    expect(initialView(undefined)).toEqual({ kind: "loading" });
    expect(renderToStaticMarkup(<Screen initial={undefined} />)).toBe("<p>placeholder</p>");
  });
});
