import { describe, expect, it } from "vitest";
import { createMemoryLedger, INTERACTIVE_RESERVE_SHARE } from "./quota-ledger";
import { createModelRouter } from "./router";
import type { ModelRoute } from "./routes";
import { createSimulatedModel, type SimulatedStep } from "./simulated-model";
import type { ModelProvider, ModelRequest } from "./types";

const route = (overrides: Partial<ModelRoute>): ModelRoute => ({
  key: "primary",
  providerId: "primary",
  model: "m",
  tiers: ["standard"],
  allowedClasses: ["public", "personal", "sensitive"],
  isToolCapable: true,
  maxInputTokens: 1000,
  limits: { requestsPerDay: 10, tokensPerDay: 10_000 },
  order: 1,
  ...overrides,
});

const request: ModelRequest = {
  tier: "standard",
  dataClass: "personal",
  messages: [{ role: "user", content: "hello" }],
  maxOutputTokens: 50,
};

const start = new Date("2026-01-05T10:00:00Z");

type Rank = Parameters<typeof createModelRouter>[0]["rank"];

function setup(routes: ModelRoute[], scripts: Record<string, SimulatedStep[]> = {}, rank?: Rank) {
  let clock = start;
  const providers = new Map<string, ModelProvider>(
    routes.map(({ providerId }) => [
      providerId,
      createSimulatedModel({ id: providerId, script: scripts[providerId] ?? [] }),
    ]),
  );
  const ledger = createMemoryLedger(() => clock);
  const router = createModelRouter({
    routes,
    providers,
    ledger,
    now: () => clock,
    circuitSeconds: 60,
    ...(rank === undefined ? {} : { rank }),
  });
  return {
    router,
    advance: (seconds: number) => {
      clock = new Date(clock.getTime() + seconds * 1000);
    },
  };
}

describe("model router", () => {
  it("serves a request from the preferred route", async () => {
    const { router } = setup([route({}), route({ key: "backup", providerId: "backup", order: 2 })]);
    const outcome = await router.generate(request);
    expect(outcome).toMatchObject({ status: "ok", routeKey: "primary" });
  });

  it("never sends secret data to any provider", async () => {
    const { router } = setup([route({})]);
    expect(await router.generate({ ...request, dataClass: "secret" })).toEqual({
      status: "no_route",
      reason: "secret_data",
    });
  });

  it("never falls back to a provider that is not allowed for the data class", async () => {
    const publicOnly = route({
      key: "public",
      providerId: "public",
      allowedClasses: ["public"],
      order: 2,
    });
    const { router } = setup([route({}), publicOnly], { primary: [{ kind: "timeout" }] });
    const outcome = await router.generate({ ...request, dataClass: "personal" });
    expect(outcome.status).toBe("failed");
  });

  it("uses a public-only route for public data when the first route fails", async () => {
    const publicOnly = route({
      key: "public",
      providerId: "public",
      allowedClasses: ["public"],
      order: 2,
    });
    const { router } = setup([route({}), publicOnly], { primary: [{ kind: "timeout" }] });
    expect(await router.generate({ ...request, dataClass: "public" })).toMatchObject({
      status: "ok",
      routeKey: "public",
    });
  });

  it("falls back to the next route on a rate limit and skips the limited route while its circuit is open", async () => {
    const { router, advance } = setup(
      [route({}), route({ key: "backup", providerId: "backup", order: 2 })],
      { primary: [{ kind: "rate_limit", retryAfterSeconds: 30 }] },
    );
    expect(await router.generate(request)).toMatchObject({ routeKey: "backup" });
    expect(await router.generate(request)).toMatchObject({ routeKey: "backup" });
    advance(31);
    expect(await router.generate(request)).toMatchObject({ routeKey: "primary" });
  });
});

describe("model router ranking", () => {
  const backup = route({ key: "backup", providerId: "backup", order: 2 });
  const publicOnly = route({ key: "public", providerId: "public", allowedClasses: ["public"] });

  it("tries routes in the ranked order and still falls back down it", async () => {
    const rank: Rank = async (candidates) => await Promise.resolve(candidates.toReversed());
    const { router } = setup([route({}), backup], { backup: [{ kind: "timeout" }] }, rank);
    expect(await router.generate(request)).toMatchObject({ status: "ok", routeKey: "primary" });
  });

  it("ignores a ranked route that is not allowed for the request and keeps dropped ones last", async () => {
    const seen: string[][] = [];
    const rank: Rank = async (candidates) => {
      seen.push(candidates.map(({ key }) => key));
      return await Promise.resolve([publicOnly]);
    };
    const { router } = setup([route({}), backup, publicOnly], {}, rank);
    expect(await router.generate(request)).toMatchObject({ status: "ok", routeKey: "primary" });
    expect(seen).toEqual([["primary", "backup"]]);
  });
});

describe("model router quota", () => {
  it("reports quota exhaustion with the reset time instead of calling the provider", async () => {
    const { router } = setup([route({ limits: { requestsPerDay: 1, tokensPerDay: 10_000 } })]);
    await router.generate(request);
    expect(await router.generate(request)).toEqual({
      status: "quota_exhausted",
      resetAt: new Date("2026-01-06T00:00:00Z"),
    });
  });

  it("keeps a share of the daily quota for interactive work", async () => {
    const { router } = setup([route({ limits: { requestsPerDay: 10, tokensPerDay: 100_000 } })]);
    const backgroundCap = Math.floor(10 * (1 - INTERACTIVE_RESERVE_SHARE));
    for (let index = 0; index < backgroundCap; index += 1) {
      expect((await router.generate(request, "background")).status).toBe("ok");
    }
    expect((await router.generate(request, "background")).status).toBe("quota_exhausted");
    expect((await router.generate(request, "interactive")).status).toBe("ok");
  });

  it("releases the reservation when a call fails so quota is not lost", async () => {
    const { router } = setup([route({ limits: { requestsPerDay: 1, tokensPerDay: 10_000 } })], {
      primary: [{ kind: "error", message: "boom" }],
    });
    expect((await router.generate(request)).status).toBe("failed");
    const retry = setup([route({ limits: { requestsPerDay: 1, tokensPerDay: 10_000 } })]);
    expect((await retry.router.generate(request)).status).toBe("ok");
  });

  it("resets quota on the next UTC day", async () => {
    const { router, advance } = setup([
      route({ limits: { requestsPerDay: 1, tokensPerDay: 10_000 } }),
    ]);
    await router.generate(request);
    advance(14 * 3600 + 1);
    expect((await router.generate(request)).status).toBe("ok");
  });

  it("refuses a prompt larger than any allowed route accepts", async () => {
    const { router } = setup([route({ maxInputTokens: 2 })]);
    const big: ModelRequest = {
      ...request,
      messages: [{ role: "user", content: "x".repeat(100) }],
    };
    expect(await router.generate(big)).toEqual({ status: "no_route", reason: "context_too_large" });
  });

  it("only offers routes that support tools when tools are requested", async () => {
    const { router } = setup([route({ isToolCapable: false })]);
    const withTools: ModelRequest = {
      ...request,
      tools: [{ name: "t", description: "d", parameters: {} }],
    };
    expect(await router.generate(withTools)).toEqual({
      status: "no_route",
      reason: "no_allowed_provider",
    });
  });
});
