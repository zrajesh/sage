import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/** Makes the next matching reads fail like a server error until `restore` is called. */
async function failReads(page: Page, pattern: RegExp) {
  let isFailing = true;
  await page.route(pattern, async (route) => {
    if (!isFailing || route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 500,
      headers: { "content-type": "application/json", "x-request-id": "req_e2e_failure" },
      body: JSON.stringify({
        error: { code: "internal", message: "x", requestId: "req_e2e_failure", details: {} },
      }),
    });
  });
  return () => {
    isFailing = false;
  };
}

// Memory's first list arrives with the page (ADR-146); the review queue still loads in the browser,
// so it shows the first-load error state.
test("a failed first load shows the cause, the request ID and a working Retry", async ({
  page,
}) => {
  await signIn(page);
  const restore = await failReads(page, /\/api\/v1\/memories\/candidates(\?.*)?$/);
  await page.goto("/memory/review");
  const alert = page.getByRole("alert").filter({ hasText: "Could not load the review queue." });
  await expect(alert).toBeVisible();
  await expect(alert.getByText("req_e2e_failure")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  restore();
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Review memories" })).toBeVisible();
});

test("a failed refresh keeps the memories on screen with an out-of-date warning", async ({
  page,
}) => {
  const fact = `I water the plants on Sundays ${Date.now()}`;
  await signIn(page);
  const created = await page.request.post("/api/v1/memories", {
    headers: { origin: BASE },
    data: { content: fact, memoryType: "profile" },
  });
  expect(created.ok()).toBe(true);
  await page.goto("/memory");
  const row = page.getByRole("list", { name: "Memories" }).getByText(fact);
  await expect(row).toBeVisible();
  const restore = await failReads(page, /\/api\/v1\/memories(\?.*)?$/);
  await page.getByRole("searchbox", { name: "Search memories" }).fill("plants");
  const warning = page.getByRole("alert").filter({ hasText: "may be out of date" });
  await expect(warning).toBeVisible();
  await expect(warning.getByText("req_e2e_failure")).toBeVisible();
  await expect(row).toBeVisible();
  restore();
  await warning.getByRole("button", { name: "Retry" }).click();
  await expect(warning).toHaveCount(0);
  await expect(row).toBeVisible();
});

// The first document list arrives with the page (ADR-146); a browser read happens when the owner
// picks a collection, and its failure keeps the list with a warning.
test("a failed document list load offers Retry with the request ID", async ({ page }) => {
  await signIn(page);
  const name = `Failing ${String(Date.now())}`;
  const created = await page.request.post("/api/v1/knowledge/collections", {
    headers: { origin: BASE },
    data: { name },
  });
  expect(created.ok()).toBe(true);
  await page.goto("/knowledge");
  const restore = await failReads(page, /\/api\/v1\/knowledge\/documents(\?.*)?$/);
  const collection = page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("button", { name });
  // A tap before the page is interactive does nothing; repeat until the collection is chosen.
  await expect(async () => {
    await collection.click();
    await expect(collection).toHaveAttribute("aria-pressed", "true", { timeout: 500 });
  }).toPass();
  const alert = page.getByRole("alert").filter({ hasText: "Could not refresh your documents." });
  await expect(alert).toBeVisible();
  await expect(alert.getByText("req_e2e_failure")).toBeVisible();
  restore();
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(alert).toHaveCount(0);
});

test("a failed search offers Retry with the request ID", async ({ page }) => {
  await signIn(page);
  await page.goto("/knowledge");
  const restore = await failReads(page, /\/api\/v1\/knowledge\/search/);
  await page.getByRole("searchbox", { name: "Search knowledge" }).fill("anything at all");
  await page.getByRole("searchbox", { name: "Search knowledge" }).press("Enter");
  const alert = page.getByRole("alert").filter({ hasText: "Search did not work." });
  await expect(alert).toBeVisible();
  await expect(alert.getByText("req_e2e_failure")).toBeVisible();
  restore();
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(alert).toHaveCount(0);
  await expect(
    page
      .getByRole("region", { name: "Search results" })
      .or(page.getByText("don’t contain anything")),
  ).toBeVisible();
});
