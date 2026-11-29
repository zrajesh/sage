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

test("onboarding without a session goes to sign-in", async ({ page }) => {
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("the interview, an import and the confirmation step save memories", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Set up Sage" }).click();
  await expect(page.getByRole("heading", { name: "Tell Sage about yourself" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await page.getByLabel("Your name").fill("Sam Onboard");
  await page.getByLabel("What you do").fill("gardener");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("radio", { name: "Short" }).click();
  await page.getByRole("button", { name: "Direct" }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Greenhouse");
  await page.getByLabel(/One-line goal/).fill("Grow tomatoes year round");
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByLabel("Notes to import").setInputFiles({
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Notes\nI like tomatoes."),
  });
  await expect(page.getByText("0 suggestions")).toBeVisible();
  await page.getByLabel("Notes to import").setInputFiles({
    name: "bad.exe",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("x"),
  });
  await expect(page.getByText("Could not read")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Confirm what Sage remembers" })).toBeVisible();
  const items = page.getByRole("list", { name: "Proposed memories" }).getByRole("listitem");
  await expect(items).toHaveCount(6);
  await expect(items.first().getByLabel("Memory text")).toHaveValue(/Sam Onboard/);
  await items.nth(1).getByLabel("Keep this memory").uncheck();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(`${BASE}/`);

  await page.goto("/memory");
  await expect(page.getByText("The owner's name is Sam Onboard.")).toBeVisible();
  await expect(page.getByText("The owner works as gardener.")).toHaveCount(0);
  await expect(page.getByText(/Greenhouse/)).toBeVisible();
});
