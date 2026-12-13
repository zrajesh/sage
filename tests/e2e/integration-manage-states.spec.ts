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

test("the Manage sheet shows a failure that Check now recorded", async ({ page }) => {
  await signIn(page);
  let isChecked = false;
  const google = () => ({
    provider: "google",
    name: "Google",
    status: isChecked ? "needs_reconnect" : "connected",
    accountLabel: "owner@example.test",
    scopes: ["gmail.readonly"],
    connectedAt: "2031-05-01T08:00:00.000Z",
    lastCheckedAt: isChecked ? "2031-05-02T08:00:00.000Z" : null,
    lastErrorCode: isChecked ? "revoked" : null,
    sources: [],
  });
  await page.route("**/api/v1/integrations", async (route) => {
    await route.fulfill({ json: { integrations: [google()] } });
  });
  await page.route("**/api/v1/integrations/google/check", async (route) => {
    isChecked = true;
    await route.fulfill({ json: { integration: google() } });
  });
  await page.route("**/api/v1/integrations/google/manage", async (route) => {
    const failed = { id: "h-2", at: "2031-05-02T08:00:00.000Z", action: "integration.failed" };
    const connected = {
      id: "h-1",
      at: "2031-05-01T08:00:00.000Z",
      action: "integration.connected",
    };
    const history = isChecked ? [failed, connected] : [connected];
    await route.fulfill({
      json: { tools: [], history: history.map((entry) => ({ ...entry, target: "google" })) },
    });
  });
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Manage" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Manage Google" });
  const history = sheet.getByRole("list", { name: "History" });
  await expect(history).toContainText("Connected");
  await expect(history).not.toContainText("Access failed");
  await sheet.getByRole("button", { name: "Check now" }).click();
  await expect(sheet.getByText("Last problem: revoked")).toBeVisible();
  await expect(history).toContainText("Access failed");
});

test("a permission that could not be saved offers Retry, which saves it", async ({ page }) => {
  await signIn(page);
  let mode = "ask";
  let attempts = 0;
  const readTool = () => ({
    id: "gmail.search",
    label: "Search mail",
    risk: "read",
    mode,
    canAllow: true,
  });
  await page.route("**/api/v1/integrations", async (route) => {
    await route.fulfill({
      json: {
        integrations: [
          {
            provider: "google",
            name: "Google",
            status: "connected",
            accountLabel: "owner@example.test",
            scopes: ["gmail.readonly"],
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
    await route.fulfill({ json: { tools: [readTool()], history: [] } });
  });
  await page.route("**/api/v1/integrations/google/tools/*", async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await route.fulfill({ status: 503, json: { error: { message: "Unavailable" } } });
      return;
    }
    mode = "off";
    await route.fulfill({ json: { tool: readTool() } });
  });
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Manage" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Manage Google" });
  const row = sheet.getByRole("list", { name: "Tool permissions" }).getByRole("listitem");
  await expect(row.getByRole("radio", { name: "Ask every time" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await row.getByRole("radio", { name: "Off" }).click();
  const failure = page.getByRole("alert").filter({ hasText: "Could not save." });
  await expect(failure).toBeVisible();
  // The refused save rolled back to the saved value.
  await expect(row.getByRole("radio", { name: "Ask every time" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await failure.getByRole("button", { name: "Retry" }).click();
  await expect(row.getByRole("radio", { name: "Off" })).toHaveAttribute("aria-checked", "true");
  expect(attempts).toBe(2);
});
