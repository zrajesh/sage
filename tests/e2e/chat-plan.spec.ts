import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("a complex request gets a plan card with steps, dependencies and completion criteria", async ({
  page,
}) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const composer = page.getByLabel("Message", { exact: true });
  await composer.fill("Plan the move: first book movers, then change the address everywhere");
  await page.getByRole("button", { name: "Send" }).click();

  const messages = page.getByRole("list", { name: "Messages" });
  const card = messages.getByRole("region", { name: "Plan, 3 steps" });
  await expect(card).toBeVisible();
  const steps = card.getByRole("listitem");
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0)).toContainText("Step 1, planned, next: Plan the move");
  await expect(steps.nth(2)).toContainText("Change the address everywhere");
  await expect(steps.nth(2)).toContainText("After step 2");
  // The plan block itself never shows as text.
  await expect(messages.getByText("<plan>")).toHaveCount(0);
  await expect(messages.getByText(/^Simulated reply to: Plan the move/)).toBeVisible();

  const toggle = card.getByRole("button", { name: "Show completion criteria" });
  await expect(card.getByText(/^Done when:/)).toHaveCount(0);
  await toggle.click();
  await expect(card.getByRole("button", { name: "Hide completion criteria" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(card.getByText(/^Done when:/)).toHaveCount(3);

  // "Run in background" hands the plan to a background run; its answer lands after the plan reply.
  const runButton = card.getByRole("button", { name: "Run in background" });
  await expect(runButton).toBeVisible();
  const box = await runButton.boundingBox();
  if (test.info().project.name.includes("mobile")) {
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await runButton.click();
  const replies = messages.getByText(/^Simulated reply to: Plan the move/);
  await expect(replies).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByRole("link", { name: "View progress" })).toHaveCount(0);
  // Only the latest reply's plan can run: once answered, the button is gone.
  await expect(runButton).toHaveCount(0);
  await expect(composer).toBeEnabled();

  // A simple question is answered directly, without a plan.
  await composer.fill("What is the capital of Portugal?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    messages.getByText("Simulated reply to: What is the capital of Portugal?"),
  ).toBeVisible();
  await expect(messages.getByRole("region", { name: /^Plan,/ })).toHaveCount(1);

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.reload();
    await expect(card).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  }
});
