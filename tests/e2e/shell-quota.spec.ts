import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

type Quota = {
  timeZone: string;
  resetsAt: string;
  replyShareUsed: number;
  routes: {
    routeKey: string;
    model: string;
    requests: { used: number; limit: number };
    tokens: { used: number; limit: number };
  }[];
};

function quotaOf(replyShareUsed: number): Quota {
  return {
    timeZone: "UTC",
    resetsAt: "2026-12-28T00:00:00.000Z",
    replyShareUsed,
    routes: [
      {
        routeKey: "groq-large",
        model: "a-model-name-long-enough-to-truncate-in-the-popover-row",
        requests: { used: 950, limit: 1000 },
        tokens: { used: 120_000, limit: 200_000 },
      },
      {
        routeKey: "cloudflare",
        model: "glm-4.7-flash",
        requests: { used: 12, limit: 5000 },
        tokens: { used: 2500, limit: 100_000 },
      },
    ],
  };
}

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;

test("the quota endpoint answers the owner only", async ({ page }) => {
  expect((await page.request.get("/api/v1/quota")).status()).toBe(401);
  await signIn(page);
  const response = await page.request.get("/api/v1/quota");
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  expect(body).toEqual({
    timeZone: expect.any(String),
    resetsAt: expect.stringMatching(/T00:00:00\.000Z$/u),
    replyShareUsed: expect.any(Number),
    routes: expect.arrayContaining([
      {
        routeKey: expect.any(String),
        model: expect.any(String),
        requests: { used: expect.any(Number), limit: expect.any(Number) },
        tokens: { used: expect.any(Number), limit: expect.any(Number) },
      },
    ]),
  });
});

test("the top bar ring shows reply quota and opens the details", async ({ page }) => {
  test.skip(isPhone(page), "phones show no quota in the top bar");
  let quota = quotaOf(0.42);
  await signIn(page);
  await page.route("**/api/v1/quota", (route) => route.fulfill({ json: quota }));
  await page.goto("/settings");
  const ring = page.getByRole("button", { name: "Model quota, 42% used today" });
  await expect(ring).toBeVisible();
  await expect(ring.locator("circle.text-accent")).toHaveCount(1);

  await ring.click();
  await expect(ring).toHaveAttribute("aria-expanded", "true");
  const details = page.getByRole("dialog", { name: "Model quota today" });
  await expect(details).toContainText("42% of chat reply quota used · resets at");
  await expect(
    details.getByRole("progressbar", { name: "groq-large quota used today" }),
  ).toHaveAttribute("aria-valuenow", "95");
  await expect(details.getByText("950 of 1,000 requests")).toBeVisible();
  await expect(details.getByText("120K of 200K tokens")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);

  // Escape closes it and returns focus to the ring.
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(ring).toBeFocused();

  // A later read follows on navigation, in the danger tone above 90%.
  quota = quotaOf(0.93);
  await page
    .getByRole("complementary", { name: "Sidebar" })
    .getByRole("link", { name: /^Projects/u })
    .click();
  const danger = page.getByRole("button", { name: "Model quota, 93% used today" });
  await expect(danger.locator("circle.text-danger")).toHaveCount(1);

  // The details link to Monitoring.
  await danger.click();
  await page
    .getByRole("dialog", { name: "Model quota today" })
    .getByRole("link", { name: "Open monitoring" })
    .click();
  await expect(page).toHaveURL(/\/monitoring$/u);
});

test("phones never read the quota", async ({ page }) => {
  test.skip(!isPhone(page), "phones only");
  let reads = 0;
  await signIn(page);
  await page.route("**/api/v1/quota", (route) => {
    reads += 1;
    return route.fulfill({ json: quotaOf(0.5) });
  });
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: /^Approvals/u })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Model quota/u })).toHaveCount(0);
  expect(reads).toBe(0);
});
