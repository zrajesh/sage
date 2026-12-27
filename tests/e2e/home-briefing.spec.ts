import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`the daily briefing is generated on Home and links each item to its record (${colorScheme})`, async ({
    page,
  }, testInfo) => {
    await signIn(page);
    await page.emulateMedia({ colorScheme });
    // The test owner's time zone is UTC.
    const today = new Date().toISOString().slice(0, 10);
    const title = `Briefing task ${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    const createdTask = await page.request.post("/api/v1/tasks", {
      headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
      data: { title, dueDate: today },
    });
    expect(createdTask.ok()).toBe(true);
    const { id } = z.object({ id: z.string() }).parse(await createdTask.json());

    await page.goto("/");
    const card = page.getByRole("region", { name: "Daily briefing" });
    const generate = card.getByRole("button", { name: /^(Generate now|Regenerate)$/ });
    // A briefing from another test may already be shown, so wait for this generation to finish.
    const generated = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/briefings") && response.request().method() === "POST",
    );
    await generate.first().click();
    expect((await generated).ok()).toBe(true);
    await expect(card.getByText(/^Today: /)).toBeVisible();

    const isPhone = testInfo.project.name === "mobile";
    const read = card.getByRole("button", { name: "Read briefing" });
    if (isPhone) {
      await expect(card.getByRole("heading", { name: "Due and overdue" })).toBeHidden();
      await read.click();
      await expect(card.getByRole("button", { name: "Hide briefing" })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
    } else {
      await expect(read).toBeHidden();
    }
    // The shared test owner may have more than ten due tasks, so the new one can be counted in
    // "And n more items" rather than listed; every listed item links to its task.
    const due = card.getByRole("list", { name: "Due and overdue" });
    await expect(due.getByRole("link").first()).toHaveAttribute("href", /^\/tasks\/[0-9a-f-]{36}$/);
    const latest = await (await page.request.get("/api/v1/briefings?kind=daily")).text();
    expect(latest.includes(`/tasks/${id}`) || /And \d+ more items?\./.test(latest)).toBe(true);
    await expect(card.getByText("Calendar is not connected.").first()).toBeVisible();
    await expect(card.getByRole("heading", { name: "Suggested focus" })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    await page.evaluate(() =>
      // A looping animation (the activity line while work runs) never finishes: skip it.
      Promise.all(
        document
          .getAnimations()
          .filter(({ effect }) => effect?.getComputedTiming().iterations !== Infinity)
          .map(({ finished }) => finished.catch(() => undefined)),
      ),
    );
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
    // Other Home tests list today's tasks (at most seven) for the same test owner.
    const removed = await page.request.delete(`/api/v1/tasks/${id}`, { headers: { origin: BASE } });
    expect(removed.ok()).toBe(true);
  });
}

test("This week switches the card to the weekly review and generates it", async ({
  page,
}, testInfo) => {
  await signIn(page);
  await page.goto("/");
  const daily = page.getByRole("region", { name: "Daily briefing" });
  await daily.getByRole("radio", { name: "This week" }).click();
  const card = page.getByRole("region", { name: "Weekly review" });
  const generated = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/briefings") && response.request().method() === "POST",
  );
  await card
    .getByRole("button", { name: /^(Generate now|Regenerate)$/ })
    .first()
    .click();
  expect((await generated).ok()).toBe(true);
  await expect(card.getByText(/^From \d{4}-\d{2}-\d{2} to /)).toBeVisible();
  if (testInfo.project.name === "mobile") {
    await card.getByRole("button", { name: "Read briefing" }).click();
  }
  await expect(card.getByRole("heading", { name: "Priorities for next week" })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
});

test("Open briefing shows the weekly review in full on its own page", async ({ page }) => {
  await signIn(page);
  await page.goto("/?briefing=weekly");
  const card = page.getByRole("region", { name: "Weekly review" });
  await card.getByRole("link", { name: "Open briefing" }).click();
  await expect(page).toHaveURL(/\/briefing\?kind=weekly$/);
  await expect(page.getByRole("heading", { name: "Briefing", level: 1 })).toBeVisible();
  const full = page.getByRole("region", { name: "Weekly review" });
  const generated = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/briefings") && response.request().method() === "POST",
  );
  await full
    .getByRole("button", { name: /^(Generate now|Regenerate)$/ })
    .first()
    .click();
  expect((await generated).ok()).toBe(true);
  // Every section shows at every width, with nothing to expand and no link back to itself.
  await expect(full.getByRole("heading", { name: "Priorities for next week" })).toBeVisible();
  await expect(full.getByRole("button", { name: "Read briefing" })).toHaveCount(0);
  await expect(full.getByRole("link", { name: "Open briefing" })).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
});
