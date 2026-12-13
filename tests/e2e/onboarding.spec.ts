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
  // Home offers "Set up Sage" only until onboarding is finished, and the desktop and mobile runs
  // share one owner, so go to the interview directly.
  await page.goto("/onboarding");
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
  // Scoped to the list: the project also appears in the Project filter.
  await expect(page.getByRole("list", { name: "Memories" }).getByText(/Greenhouse/)).toBeVisible();
  // The confirmed interview project is also a project record (ADR-017).
  const projects = await page.request.get("/api/v1/projects");
  // Other tests share this owner and add projects of their own in parallel.
  expect(await projects.json()).toMatchObject({
    items: expect.arrayContaining([
      expect.objectContaining({
        name: "Greenhouse",
        objective: "Grow tomatoes year round",
        status: "active",
      }),
    ]),
  });
  // Its memory shows on the project's Memory tab.
  await page.goto("/projects");
  await page.getByRole("link").filter({ hasText: "Greenhouse" }).first().click();
  await page.getByRole("tab", { name: "Memory" }).click();
  await expect(
    page.getByRole("list", { name: "Project memories" }).getByText(/Greenhouse/),
  ).toBeVisible();
});

test("phones show a progress bar and keep Back and Continue in a bar at the bottom", async ({
  page,
  isMobile,
}) => {
  await signIn(page);
  await page.goto("/onboarding");
  await expect(page.getByRole("heading", { name: "Tell Sage about yourself" })).toBeVisible();
  await page.getByLabel("Your name").fill("Sam Progress");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "How do you like answers?" })).toBeVisible();
  const progress = page.getByRole("progressbar", { name: "Step 2 of 5" });
  const dots = page.getByRole("list", { name: "Step 2 of 5" });
  const back = page.getByRole("button", { name: "Back" });
  const next = page.getByRole("button", { name: "Continue" });
  if (!isMobile) {
    await expect(dots).toBeVisible();
    await expect(progress).toBeHidden();
    return;
  }
  await expect(progress).toBeVisible();
  await expect(progress).toHaveAttribute("aria-valuenow", "2");
  await expect(dots).toBeHidden();
  const viewport = page.viewportSize();
  const box = await next.boundingBox();
  const backBox = await back.boundingBox();
  expect(viewport && box && backBox).toBeTruthy();
  if (viewport === null || box === null || backBox === null) return;
  // The bar sits at the bottom of the screen with both actions side by side.
  const { y, height } = box;
  expect(y + height).toBeGreaterThan(viewport.height - 80);
  expect(Math.abs(y - backBox.y)).toBeLessThan(2);
  expect(height).toBeGreaterThanOrEqual(44);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
