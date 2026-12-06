import { afterEach, describe, expect, it, vi } from "vitest";
import { ASK_TIMEOUT_MS, askEngineering } from "./api";

const BODY = { repository: "sim-owner/notes-app", kind: "analysis" } as const;

/** A fetch that never answers on its own and rejects once its signal aborts, as the browser does. */
function hangingFetch() {
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
    const { signal } = init ?? {};
    return new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener("abort", () => {
        reject(new DOMException("aborted", "AbortError"));
      });
    });
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("askEngineering", () => {
  it("reports a cancel by the owner as cancelled, not as a failure", async () => {
    hangingFetch();
    const controller = new AbortController();
    const asked = askEngineering(BODY, controller.signal);
    controller.abort();
    await expect(asked).resolves.toEqual({ kind: "cancelled" });
  });

  it("gives up with a message when the answer takes too long", async () => {
    vi.useFakeTimers();
    hangingFetch();
    const asked = askEngineering(BODY, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(ASK_TIMEOUT_MS + 1);
    await expect(asked).resolves.toEqual({
      kind: "failed",
      message: "Sage took too long to answer. Try again.",
    });
  });

  it("returns the server's message when the request is refused", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(Response.json({ error: { message: "Bad task." } }, { status: 400 })),
    );
    await expect(askEngineering(BODY, new AbortController().signal)).resolves.toEqual({
      kind: "failed",
      message: "Bad task.",
    });
  });
});
