import { expect, test } from "@playwright/test";
import { seedRunSteps } from "../helpers/seed-run-steps";
import { seedWaitingRun } from "../helpers/seed-waiting-run";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("steps the owner loaded stay shown when a running run moves on", async ({ page }) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  // Far in the future, so the run stays unfinished (and polled) without being picked up.
  const id = await seedWaitingRun(new Date(Date.now() + 6 * 60 * 60 * 1000));
  await seedRunSteps(id, { from: 1, to: 60 });

  await page.goto(`/activity/runs/${id}`);
  const steps = page.getByRole("list", { name: "Steps" }).getByRole("listitem");
  await expect(steps).toHaveCount(50);
  await page.getByRole("button", { name: "Load more steps" }).click();
  await expect(steps).toHaveCount(60);
  await expect(page.getByRole("button", { name: "Load more steps" })).toHaveCount(0);

  // The run records another step; the next poll reloads the steps without dropping page two.
  await seedRunSteps(id, { from: 61, to: 61 });
  await expect(steps).toHaveCount(61, { timeout: 15_000 });
  await expect(steps.last()).toContainText("61. Model call");
});
