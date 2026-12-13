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

async function expectCleanPage(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
}

test("settings says so when no code or browser tools are available", async ({ page }) => {
  await signIn(page);
  await page.route("**/api/v1/settings/tools", async (route) => {
    await route.fulfill({ json: { tools: [] } });
  });
  await page.goto("/settings");
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Code and browser tools" }) });
  await expect(card.getByText("No code or browser tools are available.")).toBeVisible();
  await expect(card.getByRole("list", { name: "Code and browser tools" })).toHaveCount(0);
  await expectCleanPage(page);
});

test("the Manage sheet says so when no access was granted and no tools are offered", async ({
  page,
}) => {
  await signIn(page);
  // A connected integration with nothing granted, answered by the stub so no other test is touched.
  await page.route("**/api/v1/integrations", async (route) => {
    await route.fulfill({
      json: {
        integrations: [
          {
            provider: "google",
            name: "Google",
            status: "connected",
            accountLabel: "owner@example.test",
            scopes: [],
            connectedAt: "2031-05-01T08:00:00.000Z",
            lastCheckedAt: null,
            lastErrorCode: null,
            sources: [],
          },
        ],
      },
    });
  });
  await page.route("**/api/v1/integrations/google/manage", async (route) => {
    await route.fulfill({ json: { tools: [], history: [] } });
  });
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Manage" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Manage Google" });
  await expect(sheet.getByText("No access was granted.")).toBeVisible();
  await expect(sheet.getByText("This integration offers no tools.")).toBeVisible();
  await expect(sheet.getByRole("list", { name: "Granted scopes" })).toHaveCount(0);
  await expect(sheet.getByRole("list", { name: "Tool permissions" })).toHaveCount(0);
  await expectCleanPage(page);
});
