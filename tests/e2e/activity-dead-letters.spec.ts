import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { deadLetterStatus, seedDeadLetter } from "../helpers/seed-dead-letter";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("stopped background work shows under Errors and Retry queues it again", async ({
  page,
}, testInfo) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  // Desktop and phone runs share one owner; the attempt count tells their records apart.
  const attempts = testInfo.project.name === "mobile" ? 4 : 3;
  const id = await seedDeadLetter(attempts);

  await page.goto("/activity");
  await page.getByRole("tab", { name: "Errors" }).click();
  const list = page.getByRole("list", { name: "Stopped background work" });
  const row = list.getByRole("listitem").filter({ hasText: `${attempts} attempts` });
  await expect(row.getByText("Memory extraction")).toBeVisible();
  await expect(row.getByText(/Failed after every retry/)).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);

  await row.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Queued again")).toBeVisible();
  await expect(row).toHaveCount(0);
  // The message it was about is gone, so the retried work finishes at once.
  await expect.poll(async () => await deadLetterStatus(id)).toBe("succeeded");
});

test("a retry whose run cannot continue says so and keeps the item", async ({ page }, testInfo) => {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  const attempts = testInfo.project.name === "mobile" ? 6 : 5;
  const id = await seedDeadLetter(attempts, "agent_run");

  await page.goto("/activity");
  await page.getByRole("tab", { name: "Errors" }).click();
  const list = page.getByRole("list", { name: "Stopped background work" });
  const row = list.getByRole("listitem").filter({ hasText: `${attempts} attempts` });
  await row.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("This can no longer run again")).toBeVisible();
  await expect(row).toHaveCount(1);
  expect(await deadLetterStatus(id)).toBe("dead");
});

test("the dead-letter list needs a signed-in owner and retry checks the origin", async ({
  request,
}) => {
  expect((await request.get("/api/v1/workflows/dead-letters")).status()).toBe(401);
  const signIn = await request.post("/api/v1/auth/test-sign-in", { headers: { origin: BASE } });
  expect(signIn.status()).toBe(200);
  const retry = await request.post(
    "/api/v1/workflows/dead-letters/00000000-0000-4000-8000-000000000000/retry",
    { headers: { origin: "https://elsewhere.example" } },
  );
  expect(retry.status()).toBe(403);
  const missing = await request.post("/api/v1/workflows/dead-letters/not-an-id/retry", {
    headers: { origin: BASE },
  });
  expect(missing.status()).toBe(404);
});
