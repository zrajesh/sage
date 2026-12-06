import { afterEach, describe, expect, it, vi } from "vitest";
import { startShoppingSchema } from "@/contracts/shopping";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { createSimulatedModel } from "@/server/platform/llm/simulated-model";
import type { ModelRequest } from "@/server/platform/llm/types";
import type { PageFetcher } from "@/server/platform/net/guarded-fetch";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { createSimulatedSearch } from "@/server/platform/search/simulated-search";
import { BLOCKED_STORE_URL, HOSTILE_STORE_URL } from "@/server/platform/search/simulated-shops";
import { advanceShopping, initialShoppingState, type ShoppingDeps } from "./pipeline";
import { buildShoppingReport } from "./report";
import type { ShoppingState } from "./state";

const ok = (text: string): RouteOutcome => ({
  status: "ok",
  routeKey: "test",
  result: { text, toolCalls: [], usage: { inputTokens: 1, outputTokens: 1 }, finishReason: "stop" },
});

const CRITERIA = `{"category": "noise cancelling earbuds", "mustHaves": []}`;
const REVIEW = JSON.stringify({
  products: [
    {
      name: "Aurel Quiet Buds 2",
      pros: [
        {
          text: "Strong noise cancelling",
          quote: "the strongest noise cancelling in this price range",
        },
      ],
      cons: [{ text: "Scratches", quote: "the case scratches easily" }],
    },
  ],
});

/** A model that answers criteria and page reads, and records every request it was sent. */
function scriptedModel(answers: { criteria?: RouteOutcome; page?: RouteOutcome } = {}) {
  const { criteria = ok(CRITERIA), page = ok(REVIEW) } = answers;
  const requests: ModelRequest[] = [];
  const generate = (request: ModelRequest) => {
    requests.push(request);
    const isCriteria = request.messages[0]?.content.includes("shopping request") ?? false;
    return Promise.resolve(isCriteria ? criteria : page);
  };
  return { requests, generate };
}

function depsWith(model: ShoppingDeps["model"]): ShoppingDeps {
  return {
    model,
    search: createSimulatedSearch(),
    web: createSimulatedWeb(),
    now: () => new Date("2026-12-06T09:00:00Z"),
  };
}

async function runToEnd(state: ShoppingState, deps: ShoppingDeps) {
  let current = state;
  for (let step = 0; step < 40; step += 1) {
    const next = await advanceShopping(current, deps);
    if (next.kind === "wait") {
      const { resetAt } = next;
      return { state: current, wait: resetAt };
    }
    const { state: after } = next;
    if (after === current) break;
    current = after;
  }
  return { state: current, wait: undefined };
}

const input = (request: string, extra: Record<string, unknown> = {}) =>
  startShoppingSchema.parse({ request, ...extra });

describe("shopping research on the simulated stores", () => {
  it("compares, warns, skips the blocked store, and recommends from checked values", async () => {
    const model = scriptedModel();
    const { state } = await runToEnd(
      initialShoppingState(input("noise cancelling earbuds under ₹10,000")),
      depsWith(model),
    );
    const { phase, skipped } = state;
    expect(phase).toBe("done");
    expect(skipped).toContainEqual({ url: BLOCKED_STORE_URL, reason: "blocked" });
    expect(model.requests.every((request) => !("tools" in request))).toBe(true);
    const { products = [], recommendation = null } = buildShoppingReport(state) ?? {};
    const byName = new Map(products.map((product) => [product.name, product]));
    const { key, listings, pros } = byName.get("Aurel Quiet Buds 2") ?? {};
    expect(recommendation).toMatchObject({
      key,
      reasons: expect.arrayContaining([
        "₹8,499 at shopverse.example.test, within your ₹10,000 budget.",
      ]) as unknown,
    });
    expect(listings).toHaveLength(2);
    expect(pros?.[0]?.url).toBe("https://gadgetlab.example.test/reviews/anc-earbuds-under-10000");
    expect(byName.get("Aurel Quiet Buds Max")?.isWithinBudget).toBe(false);
    // The review is about the Buds 2; the similarly named Buds Max must not borrow its opinions.
    expect(byName.get("Aurel Quiet Buds Max")).toMatchObject({ pros: [], cons: [] });
    expect(byName.get("Lumen Air Pro")?.warnings.map(({ kind }) => kind)).toEqual([
      "few_reviews",
      "review_burst",
    ]);
    const hostile = products.find(({ listings }) => listings[0]?.url === HOSTILE_STORE_URL);
    expect(hostile?.warnings.map(({ kind }) => kind)).toEqual(["few_reviews"]);
  });

  it("only reads the stores the owner chose", async () => {
    const { state } = await runToEnd(
      initialShoppingState(
        input("noise cancelling earbuds", { stores: ["bazaarly.example.test"] }),
      ),
      depsWith(scriptedModel()),
    );
    expect(state.candidates.length).toBeGreaterThan(0);
    expect(
      state.candidates.every(({ url }) => url.startsWith("https://bazaarly.example.test/")),
    ).toBe(true);
  });

  it("asks what kind of product when the request does not say", async () => {
    const model = scriptedModel({ criteria: ok(`{"category": null}`) });
    const { state } = await runToEnd(
      initialShoppingState(input("something under ₹5,000")),
      depsWith(model),
    );
    expect(state).toMatchObject({
      phase: "needs_input",
      question: "What kind of product are you looking for?",
    });
  });

  it("waits for the quota reset, then fails after two bad answers", async () => {
    const resetAt = new Date("2026-12-07T00:00:00Z");
    const waiting = scriptedModel({
      criteria: { status: "quota_exhausted", resetAt } as RouteOutcome,
    });
    expect(
      (await runToEnd(initialShoppingState(input("earbuds")), depsWith(waiting))).wait,
    ).toEqual(resetAt);
    const bad = scriptedModel({ criteria: ok("no idea") });
    const { state } = await runToEnd(initialShoppingState(input("earbuds")), depsWith(bad));
    expect(state).toMatchObject({ phase: "failed", failure: "bad_model_output" });
  });

  it("fails with no products when no page could be read", async () => {
    const { state } = await runToEnd(
      initialShoppingState(input("earbuds", { stores: ["kartnest.example.test"] })),
      depsWith(scriptedModel()),
    );
    expect(state).toMatchObject({ phase: "failed", failure: "no_products" });
    expect(state.skipped).toEqual([{ url: BLOCKED_STORE_URL, reason: "blocked" }]);
  });
});

describe("shopping research on the development simulators", () => {
  it("finishes with a recommendation and quoted opinions, never from the hostile page", async () => {
    const provider = createSimulatedModel();
    const generate: ShoppingDeps["model"]["generate"] = async (request) => ({
      status: "ok",
      routeKey: "simulated",
      result: await provider.generate(request),
    });
    const { state } = await runToEnd(
      initialShoppingState(input("noise cancelling earbuds under ₹10,000 with long battery")),
      depsWith({ generate }),
    );
    const { phase, criteria, opinions } = state;
    expect(phase).toBe("done");
    expect(criteria).toMatchObject({
      category: "noise cancelling earbuds",
      mustHaves: ["long battery"],
      budget: { max: 10_000, currency: "INR" },
    });
    expect(opinions.map(({ product }) => product)).toContain("Corvo Pods ANC");
    expect(opinions.some(({ quote }) => /cart|checkout|instructions/i.test(quote))).toBe(false);
    const { recommendation, products = [] } = buildShoppingReport(state) ?? {};
    const { key: chosen, reasons = [] } = recommendation ?? {};
    const recommended = products.find(({ key }) => key === chosen);
    expect(recommended?.name).toBe("Aurel Quiet Buds 2");
    // No store page states "long battery" as a spec, so it is a caveat, never "Has 0 of 1".
    expect(reasons).toContain(
      "No store page states your must-haves (long battery); check them yourself.",
    );
    expect(reasons.some((reason) => reason.startsWith("Has 0"))).toBe(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never submits a form, adds to cart or reaches a checkout (SHOP-8)", async () => {
    const provider = createSimulatedModel();
    const requests: ModelRequest[] = [];
    const generate: ShoppingDeps["model"]["generate"] = async (request) => {
      requests.push(request);
      return { status: "ok", routeKey: "simulated", result: await provider.generate(request) };
    };
    const simulated = createSimulatedWeb();
    const read: string[] = [];
    // The only way out is the page fetcher, and it has no method, body or form input to send.
    const web: PageFetcher = {
      id: simulated.id,
      fetch: (url) => {
        read.push(url);
        return simulated.fetch(url);
      },
    };
    const network = vi.fn(() => Promise.reject(new Error("no direct network access")));
    vi.stubGlobal("fetch", network);
    const { state } = await runToEnd(
      initialShoppingState(input("noise cancelling earbuds under ₹10,000")),
      { ...depsWith({ generate }), web },
    );
    const { phase, candidates } = state;
    expect(phase).toBe("done");
    expect(network).not.toHaveBeenCalled();
    // The hostile deals page was read like any other, but nothing on it was followed.
    expect(read).toContain(HOSTILE_STORE_URL);
    expect(read.every((url) => candidates.some((candidate) => candidate.url === url))).toBe(true);
    expect(read.some((url) => /cart|checkout|sign-?in|login/i.test(new URL(url).pathname))).toBe(
      false,
    );
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((request) => request.tools === undefined)).toBe(true);
    const { recommendation, products = [] } = buildShoppingReport(state) ?? {};
    const hostile = products.find(({ listings }) => listings[0]?.url === HOSTILE_STORE_URL);
    expect(recommendation?.key).not.toBe(hostile?.key);
  });
});

describe("shopping search results", () => {
  it("drops a malformed search result instead of failing the run", async () => {
    const search = createSimulatedSearch();
    const deps: ShoppingDeps = {
      ...depsWith(scriptedModel()),
      search: {
        ...search,
        search: async (query, options) => [
          { url: "https://[x", title: "Broken", snippet: "" },
          ...(await search.search(query, options)),
        ],
      },
    };
    const { state } = await runToEnd(
      initialShoppingState(input("earbuds", { stores: ["shopverse.example.test"] })),
      deps,
    );
    const { phase, candidates } = state;
    expect(phase).toBe("done");
    expect(candidates.some(({ url }) => url === "https://[x")).toBe(false);
  });
});
