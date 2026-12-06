/**
 * Price watches on real Postgres (task 6.4 step 5, SHOP-6, ADR-078): watching a compared product
 * makes one active daily automation (again returns the same one), an automation run queues a price
 * check as its own work, a check records the lowest stated price and notifies once when it drops
 * below the last check, a blocked store is counted and never retried another way, and owners are
 * isolated. The model, search and pages of the comparison are the development simulators; the
 * watched pages are served by a stub that states the price the test chooses.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { automationActionSchema } from "@/contracts/automations";
import { queueManualRun } from "@/server/modules/automations/service";
import { removeResearchReport, saveResearchReport } from "@/server/modules/knowledge/service";
import {
  getShopping,
  runShoppingSlice,
  startShopping,
  watchProductPrice,
} from "@/server/modules/shopping/service";
import type { WorkflowJob } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedModel } from "@/server/platform/llm/simulated-model";
import { FetchRefusedError, type PageFetcher } from "@/server/platform/net/guarded-fetch";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { createSimulatedSearch } from "@/server/platform/search/simulated-search";
import { runAutomationAction } from "@/workflows/automation-run";
import { createPriceCheckHandler } from "@/workflows/price-check";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);
const NOW = new Date("2026-12-06T09:00:00Z");

/** A finished comparison on the simulators; returns its id and the recommended product. */
async function comparison() {
  const id = await as(owner, (tx) =>
    startShopping(tx, {
      userId: owner,
      input: { request: "noise cancelling earbuds under ₹10,000", mustHaves: [], stores: [] },
    }),
  );
  const provider = createSimulatedModel();
  const job: WorkflowJob = {
    userId: owner,
    input: { runId: id },
    renewLease: () => Promise.resolve(true),
    resumeAt: () => undefined,
  };
  const deps = {
    ...{ db: sql, search: createSimulatedSearch(), web: createSimulatedWeb(), now: () => NOW },
    model: {
      generate: async (request: Parameters<typeof provider.generate>[0]) =>
        ({
          status: "ok",
          routeKey: "simulated",
          result: await provider.generate(request),
        }) as const,
    },
    saveReport: async (userId: string, input: Parameters<typeof saveResearchReport>[1]) =>
      (await saveResearchReport(userId, input)).document.id,
    removeReport: removeResearchReport,
  };
  expect(await runShoppingSlice(deps, job, id)).toBe("done");
  const { report } = await as(owner, (tx) => getShopping(tx, id));
  const { products = [], recommendation = null } = report ?? {};
  const product = products.find(({ key }) => key === recommendation?.key);
  if (product === undefined || product.lowestPrice === null) {
    throw new Error("The comparison recommends a priced product.");
  }
  return { id, product };
}

/** Store pages that state `prices[url]` for the product named `name`; a missing url is blocked. */
function stubWeb(name: string, prices: Record<string, number>): PageFetcher {
  return {
    id: "stub",
    fetch: (url) => {
      const amount = prices[url];
      if (amount === undefined) {
        return Promise.reject(new FetchRefusedError("Blocked.", "unavailable", 403));
      }
      const data = {
        "@context": "https://schema.org",
        "@type": "Product",
        name,
        offers: {
          "@type": "Offer",
          price: amount,
          priceCurrency: "INR",
          availability: "https://schema.org/InStock",
        },
      };
      const html = `<html><script type="application/ld+json">${JSON.stringify(data)}</script></html>`;
      return Promise.resolve({
        url,
        mediaType: "text/html",
        bytes: new TextEncoder().encode(html),
      });
    },
  };
}

const check = (web: PageFetcher, runId: string) =>
  createPriceCheckHandler(() => ({ db: sql, web, now: () => NOW }))({
    userId: owner,
    input: { runId },
    renewLease: () => Promise.resolve(true),
    resumeAt: () => undefined,
  });

const manualRun = (automationId: string) =>
  as(owner, (tx) => queueManualRun(tx, { userId: owner, automationId }));

const dropNotes = () =>
  as(
    owner,
    (tx) => tx<{ title: string; link: string }[]>`
      select title, link from notifications where type = 'price_drop' order by created_at`,
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  const base = Date.now() % 1_000_000_000;
  for (const [id, gid] of [
    [owner, `pw${String(base)}`],
    [other, `pw${String(base + 1)}`],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});

afterAll(async () => {
  await sql.end();
});

describe("price watches", () => {
  it("watches a compared product once, checks it as its own work and notifies on a drop", async () => {
    const { id, product } = await comparison();
    const { key: productKey, name, lowestPrice, listings } = product;
    const watch = { userId: owner, id, productKey, now: NOW };
    const automationId = await as(owner, (tx) => watchProductPrice(tx, watch));
    expect(await as(owner, (tx) => watchProductPrice(tx, watch))).toBe(automationId);
    const { watches } = await as(owner, (tx) => getShopping(tx, id));
    expect(watches).toEqual([{ productKey, automationId, isActive: true }]);
    const [definition] = await as(
      owner,
      (tx) => tx<{ status: string; name: string; trigger: { schedule: { frequency: string } } }[]>`
        select status, name, trigger from automation_definitions where id = ${automationId}`,
    );
    const { status, name: automationName, trigger } = definition ?? {};
    expect(status).toBe("active");
    expect(automationName).toBe(`Price: ${name}`);
    expect(trigger?.schedule.frequency).toBe("daily");

    // The automation run only queues the check: no page is read inside its transaction.
    const first = await manualRun(automationId);
    const [stored] = await as(
      owner,
      (tx) => tx<{ action: unknown }[]>`
        select action from automation_definitions where id = ${automationId}`,
    );
    await as(owner, (tx) =>
      runAutomationAction(tx, {
        userId: owner,
        runId: first,
        action: automationActionSchema.parse(stored?.action),
      }),
    );
    const queued = await as(
      owner,
      (tx) => tx<{ kind: string }[]>`select kind from workflow_records where subject_id = ${first}`,
    );
    expect(queued.map(({ kind }) => kind)).toContain("price_check");

    const price = lowestPrice?.amount ?? 0;
    const urls = listings.filter(({ price: stated }) => stated !== null).map(({ url }) => url);
    const same = Object.fromEntries(urls.map((url) => [url, price]));
    await check(stubWeb(name, same), first);
    expect(await dropNotes()).toEqual([]);

    const second = await manualRun(automationId);
    const [cheapUrl = ""] = urls;
    const lower = { ...same, [cheapUrl]: price - 500 };
    await check(stubWeb(name, lower), second);
    await check(stubWeb(name, lower), second);
    const notes = await dropNotes();
    expect(notes).toHaveLength(1);
    expect(notes[0]?.link).toBe(`/knowledge/shopping/${id}`);
    expect(notes[0]?.title).toContain(name);

    // The next drop is measured from the last priced check, not the comparison's price.
    await check(stubWeb(name, lower), await manualRun(automationId));
    expect(await dropNotes()).toHaveLength(1);
    const amounts = await as(
      owner,
      (tx) => tx<{ amount: string }[]>`
        select amount from price_checks where automation_id = ${automationId} order by created_at`,
    );
    expect(amounts.map(({ amount }) => Number(amount))).toEqual([price, price - 500, price - 500]);
  });
});

describe("price checks", () => {
  it("counts a blocked store and records no price without comparing", async () => {
    const { id, product } = await comparison();
    const { key: productKey, name, listings } = product;
    const automationId = await as(owner, (tx) =>
      watchProductPrice(tx, { userId: owner, id, productKey, now: NOW }),
    );
    const before = (await dropNotes()).length;
    await check(stubWeb(name, {}), await manualRun(automationId));
    const rows = await as(
      owner,
      (tx) => tx<{ status: string; amount: string | null; pages_blocked: number }[]>`
        select status, amount, pages_blocked from price_checks where automation_id = ${automationId}`,
    );
    const priced = listings.filter(({ price }) => price !== null);
    expect(rows).toEqual([{ status: "no_price", amount: null, pages_blocked: priced.length }]);
    expect(await dropNotes()).toHaveLength(before);
  });

  it("makes one watch when the same product is watched twice at once (B5)", async () => {
    const { id, product } = await comparison();
    const watch = { userId: owner, id, productKey: product.key, now: NOW };
    const ids = await Promise.all(
      [1, 2, 3].map(() => as(owner, (tx) => watchProductPrice(tx, watch))),
    );
    expect(new Set(ids).size).toBe(1);
    const { watches } = await as(owner, (tx) => getShopping(tx, id));
    expect(watches).toHaveLength(1);
  });

  it("refuses unknown products and other owners' comparisons", async () => {
    const { id, product } = await comparison();
    const { key: productKey } = product;
    await expect(
      as(owner, (tx) =>
        watchProductPrice(tx, { userId: owner, id, productKey: "nothing", now: NOW }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      as(other, (tx) => watchProductPrice(tx, { userId: other, id, productKey, now: NOW })),
    ).rejects.toMatchObject({ status: 404 });
    const seen = await as(other, (tx) => tx`select id from price_checks`);
    expect(seen).toHaveLength(0);
  });
});
