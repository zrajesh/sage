/**
 * Shopping research end to end (task 6.4, design 04 section 13a) on the simulated stores, search
 * and model: the API starts once per key and isolates nothing it should not; the palette opens
 * "Research a purchase" with its estimate, and the run page shows the comparison with its
 * recommendation, warnings and store links that open in a new tab.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function expectClean(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
}

test("shopping research needs a signed-in owner and the same origin", async ({ page }) => {
  expect((await page.request.get("/api/v1/shopping")).status()).toBe(401);
  expect((await page.request.get("/api/v1/shopping/estimate")).status()).toBe(401);
  await signIn(page);
  const crossOrigin = await page.request.post("/api/v1/shopping", {
    headers: { origin: "https://elsewhere.example", "idempotency-key": unique() },
    data: { request: "earbuds" },
  });
  expect(crossOrigin.status()).toBe(403);
});

test("shopping research starts once per key, lists, and cancels at most once", async ({ page }) => {
  await signIn(page);
  const api = page.request;
  const estimate = z
    .object({ tokens: z.number(), searchCredits: z.number(), pages: z.number() })
    .parse(await (await api.get("/api/v1/shopping/estimate")).json());
  expect(estimate).toEqual({ tokens: 74_000, searchCredits: 2, pages: 12 });

  const key = unique();
  const start = () =>
    api.post("/api/v1/shopping", {
      headers: { origin: BASE, "idempotency-key": key },
      data: { request: `earbuds ${unique().slice(0, 4)}`.slice(0, 20) },
    });
  const first = await start();
  expect(first.status()).toBe(201);
  const { id } = z.object({ id: z.uuid() }).parse(await first.json());
  // The same key with a different body is a conflict, never a second run.
  expect([201, 409, 422]).toContain((await start()).status());

  const list = z
    .object({ items: z.array(z.object({ id: z.string() })) })
    .parse(await (await api.get("/api/v1/shopping")).json());
  expect(list.items.map(({ id: seen }) => seen)).toContain(id);
  expect((await api.get(`/api/v1/shopping/${id}`)).status()).toBe(200);
  expect((await api.get("/api/v1/shopping/not-an-id")).status()).toBe(404);

  const cancel = () => api.post(`/api/v1/shopping/${id}/cancel`, { headers: { origin: BASE } });
  // The simulators may finish the run first; either way it cannot be cancelled twice.
  expect([204, 409]).toContain((await cancel()).status());
  expect((await cancel()).status()).toBe(409);
});

test("a purchase researched from the palette shows a cited comparison", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await page
    .getByRole("button", { name: /^Search/ })
    .first()
    .click();
  const palette = page.getByRole("dialog", { name: "Search or ask" });
  await palette.getByLabel("Search commands").fill("purchase");
  await palette.getByRole("button", { name: "Research a purchase" }).click();

  const dialog = page.getByRole("dialog", { name: "Research a purchase" });
  await expect(dialog.getByText("About 74,000 tokens at most · 2 search credits")).toBeVisible();
  await dialog.getByRole("button", { name: "Start research" }).click();
  await expect(dialog.getByText("Say what you want to buy in a few words.")).toBeVisible();
  await dialog.getByRole("textbox", { name: "Budget (₹) (optional)" }).fill("lots");
  await dialog.getByRole("button", { name: "Start research" }).click();
  await expect(dialog.getByText("Enter an amount in rupees, like 10,000.")).toBeVisible();
  await expectClean(page);

  await dialog.getByRole("textbox", { name: "What you want" }).fill("noise cancelling earbuds");
  await dialog.getByRole("textbox", { name: "Budget (₹) (optional)" }).fill("10,000");
  await dialog.getByRole("textbox", { name: "Must-haves (optional)" }).fill("long battery");
  await expect(dialog.getByRole("list", { name: "Must-haves" })).toHaveText("long battery");
  await dialog.getByRole("button", { name: "Start research" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "View progress" }).click();
  await expect(page).toHaveURL(/\/knowledge\/shopping\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("noise cancelling earbuds");

  await expect(page.getByRole("heading", { name: "Recommended: Aurel Quiet Buds 2" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole("link", { name: "Open in Knowledge" })).toBeVisible();
  const open = page.getByRole("link", { name: /^Open product page for Aurel Quiet Buds 2/ });
  await expect(open.first()).toHaveAttribute("target", "_blank");
  await expect(open.first()).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.getByText(/^only \d+ reviews$/).first()).toBeAttached();
  await expect(page.getByText("Refuses automated access, skipped").first()).toBeVisible();
  const table = page.getByRole("table", { name: "Products compared across stores" });
  const isWide = (page.viewportSize()?.width ?? 0) >= 1024;
  await expect(table).toBeVisible({ visible: isWide });
  await expectClean(page);
});

const runSchema = z.object({
  status: z.string(),
  report: z.nullable(z.object({ recommendation: z.nullable(z.object({ key: z.string() })) })),
});

/** Starts a run through the API and waits until the simulators finish it. */
async function finishedRun(page: Page) {
  const api = page.request;
  const started = await api.post("/api/v1/shopping", {
    headers: { origin: BASE, "idempotency-key": unique() },
    data: { request: "noise cancelling earbuds under ₹10,000" },
  });
  const { id } = z.object({ id: z.uuid() }).parse(await started.json());
  let key = "";
  await expect(async () => {
    const { status, report } = runSchema.parse(
      await (await api.get(`/api/v1/shopping/${id}`)).json(),
    );
    expect(status).toBe("done");
    key = report?.recommendation?.key ?? "";
  }).toPass({ timeout: 20_000 });
  return { id, key };
}

test("watching a compared product's price makes one daily automation", async ({ page }) => {
  await signIn(page);
  const { id, key } = await finishedRun(page);
  const watch = (productKey: string, origin = BASE) =>
    page.request.post(`/api/v1/shopping/${id}/watch`, {
      headers: { origin },
      data: { productKey },
    });
  expect((await watch(key, "https://elsewhere.example")).status()).toBe(403);
  expect((await watch("no-such-product")).status()).toBe(404);

  await page.goto(`/knowledge/shopping/${id}`);
  const recommended = page.getByRole("heading", { name: "Recommended: Aurel Quiet Buds 2" });
  await expect(recommended).toBeVisible();
  await page.getByRole("button", { name: "Watch price of Aurel Quiet Buds 2" }).first().click();
  const watching = page.getByRole("link", { name: /^Watching price for Aurel Quiet Buds 2/ });
  await expect(watching.first()).toBeVisible();
  // The button became a link: focus follows it, and a toast says what happened.
  await expect(watching.first()).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Watching the price of" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Watch price of Aurel Quiet Buds 2" })).toHaveCount(
    0,
  );
  await expectClean(page);

  // Watching again through the API returns the same automation.
  const again = z.object({ automationId: z.uuid() }).parse(await (await watch(key)).json());
  await watching.first().click();
  await expect(page).toHaveURL(`/automations/${again.automationId}`);
  await expect(page.getByText("Watch a price")).toBeVisible();
  await expect(page.getByText("Every day at", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the comparison" })).toHaveAttribute(
    "href",
    `/knowledge/shopping/${id}`,
  );
  await expectClean(page);
});

test("cancelling a running research keeps focus on the page and says so", async ({ page }) => {
  await signIn(page);
  const { id } = await finishedRun(page);
  // The simulators finish too fast to cancel for real: show the run as running until cancelled.
  let isCancelled = false;
  await page.route(`**/api/v1/shopping/${id}/cancel`, async (route) => {
    isCancelled = true;
    await route.fulfill({ status: 200, json: {} });
  });
  await page.route(`**/api/v1/shopping/${id}`, async (route) => {
    const response = await route.fetch();
    const run = z.record(z.string(), z.unknown()).parse(await response.json());
    const status = isCancelled ? "cancelled" : "running";
    await route.fulfill({ response, json: { ...run, status, report: null, documentId: null } });
  });
  await page.goto(`/knowledge/shopping/${id}`);
  await page.getByRole("button", { name: "Cancel research" }).click();
  const confirm = page.getByRole("dialog", { name: "Cancel this research?" });
  await confirm.getByRole("button", { name: "Cancel research" }).click();
  await expect(page.getByText("This research was cancelled.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel research" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Research cancelled" })).toBeVisible();
  await expectClean(page);
});

test("closing the purchase dialog gives focus back instead of dropping it (F8)", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/");
  const search = page.getByRole("button", { name: /^Search/ }).first();
  await search.click();
  const palette = page.getByRole("dialog", { name: "Search or ask" });
  await palette.getByLabel("Search commands").fill("purchase");
  await palette.getByRole("button", { name: "Research a purchase" }).click();
  const dialog = page.getByRole("dialog", { name: "Research a purchase" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
  await expect(search).toBeFocused();
});
