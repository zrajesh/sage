import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { seedWaitingRun } from "../helpers/seed-waiting-run";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("a background run waiting for quota says when it resumes and can be cancelled", async ({
  page,
}) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  const resumeAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const id = await seedWaitingRun(resumeAt);

  await page.goto(`/activity/runs/${id}`);
  await expect(page.getByRole("heading", { name: "Background work" })).toBeVisible();
  const banner = page.getByRole("status").filter({ hasText: "at today's limit" });
  await expect(banner).toContainText("All models for this task are at today's limit. Resumes at");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Cancel requested", { exact: true })).toBeVisible();
  // A waiting run ends at once: no "stops at its next step" notice, no resume time.
  await expect(page.getByRole("main").getByText("Cancelled")).toBeVisible();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
});

test("a run waiting for a connected service's rate limit says so, not that models ran out", async ({
  page,
}) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  const resumeAt = new Date(Date.now() + 15 * 60 * 1000);
  const id = await seedWaitingRun(resumeAt, "rate_limited");

  await page.goto(`/activity/runs/${id}`);
  await expect(page.getByRole("heading", { name: "Background work" })).toBeVisible();
  const banner = page.getByRole("status").filter({ hasText: "limiting requests" });
  await expect(banner).toContainText(
    "A connected service is limiting requests. The same step runs again at",
  );
  await expect(page.getByText("at today's limit")).toHaveCount(0);
  // Waiting is not an error: no error banner.
  await expect(page.getByText(/error:/)).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("main").getByText("Cancelled")).toBeVisible();
  await expect(banner).toHaveCount(0);
});
