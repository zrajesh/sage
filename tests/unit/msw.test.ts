import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const server = setupServer(
  http.get("https://provider.test/ping", () => HttpResponse.json({ ok: true })),
);
beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
});
afterAll(() => {
  server.close();
});

describe("network boundary fake", () => {
  it("answers a provider call without touching the real network", async () => {
    const response = await fetch("https://provider.test/ping");
    expect(await response.json()).toEqual({ ok: true });
  });

  it("rejects calls nobody mocked", async () => {
    await expect(fetch("https://unmocked.test/")).rejects.toThrow();
  });
});
