import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

// Desktop and phone runs share the test owner, so each connects its own provider.
const PROVIDERS = {
  desktop: { id: "github", name: "GitHub", source: "Repositories" },
  mobile: { id: "google", name: "Google", source: "Gmail" },
} as const;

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

const cardIn = (page: Page, section: "Connected" | "Available", name: string) =>
  page
    .getByRole("region", { name: section })
    .locator("section")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });

test("connects an integration, checks it and disconnects it", async ({ page }, testInfo) => {
  const { mobile, desktop } = PROVIDERS;
  const { id, name, source } = testInfo.project.name === "mobile" ? mobile : desktop;
  await signIn(page);
  // Start from a clean state if an earlier run stopped half way.
  await page.request.delete(`/api/v1/integrations/${id}`, { headers: { origin: BASE } });

  await page.goto("/integrations");
  await expect(page.getByRole("heading", { name: "Integrations", level: 1 })).toBeVisible();
  const available = cardIn(page, "Available", name);
  await expect(available.getByText("Not connected")).toBeVisible();
  await available.getByRole("button", { name: "Connect" }).click();

  const banner = page.getByText("Connected. Sage can now read what you granted.");
  await expect(banner).toBeVisible();
  await expect(page).toHaveURL(/\/integrations$/);
  const connected = cardIn(page, "Connected", name);
  await expect(connected.getByText("Connected", { exact: true })).toBeVisible();
  await expect(connected.getByText(`${source}: available`)).toBeVisible();
  await expectCleanPage(page);

  await connected.getByRole("button", { name: "Check now" }).click();
  await expect(connected.getByText("Connected", { exact: true })).toBeVisible();

  await connected.getByRole("button", { name: "Disconnect" }).click();
  const dialog = page.getByRole("dialog", { name: `Disconnect ${name}?` });
  await expect(dialog.getByText("deletes the stored credentials")).toBeVisible();
  await dialog.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Disconnected and access revoked")).toBeVisible();
  await expect(banner).toHaveCount(0);
  await expect(cardIn(page, "Available", name).getByText("Not connected")).toBeVisible();
});

test("explains a connect request that came back expired", async ({ page }) => {
  await signIn(page);
  await page.goto("/api/v1/integrations/github/callback?code=sim-ok&state=forged");
  await expect(page.getByText("The connection request expired.")).toBeVisible();
  await expect(page).toHaveURL(/\/integrations$/);
});
