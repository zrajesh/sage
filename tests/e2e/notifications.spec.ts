import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { seedNotification } from "../helpers/seed-notification";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

const testCard = (page: Page) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: "Test notification" }) });

async function expectCleanPage(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
}

test("the bell shows unread notifications; the sheet opens, dismisses and marks read", async ({
  page,
}, testInfo) => {
  await signIn(page);
  const title = `Synthetic paused plan ${testInfo.project.name} ${Date.now()}`;
  await seedNotification(title);
  await page.goto("/");
  const home = page.getByRole("region", { name: "Latest notifications" });
  await expect(home.getByRole("link", { name: title })).toBeVisible();
  await page.getByRole("button", { name: "Notifications, unread" }).click();
  const sheet = page.getByRole("dialog", { name: "Notifications" });
  const item = sheet.getByRole("listitem").filter({ hasText: title });
  await expect(item.getByText("It failed 3 times in a row.")).toBeVisible();
  await expect(item.getByText("High priority")).toBeAttached();
  await expectCleanPage(page);

  await sheet.getByRole("tab", { name: "Unread" }).click();
  await expect(item).toBeVisible();
  await item.getByRole("button", { name: "Dismiss" }).click();
  await expect(item).toHaveCount(0);
  await sheet.getByRole("tab", { name: "All" }).click();
  await expect(sheet.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
});

/** Real touch input through the browser, so the row sees pointer events of type "touch". */
async function swipe(page: Page, row: Locator, dx: number) {
  await row.scrollIntoViewIfNeeded();
  const box = await row.boundingBox();
  if (box === null) throw new Error("row is not on screen");
  const { x: left, y: top, width, height } = box;
  const [x, y] = [left + width / 2, top + height / 2];
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let step = 1; step <= 5; step += 1) {
    const point = { x: x + (dx * step) / 5, y };
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("phones dismiss a notification by swiping it away, and Undo brings it back unread", async ({
  page,
  isMobile,
}, testInfo) => {
  test.skip(!isMobile, "swipe to dismiss is a phone pattern (design 06)");
  await signIn(page);
  const title = `Synthetic swiped plan ${testInfo.project.name} ${Date.now()}`;
  await seedNotification(title);
  await page.goto("/notifications");
  const item = page.getByRole("listitem").filter({ hasText: title });
  await expect(item).toBeVisible();

  await swipe(page, item, 30);
  await expect(item).toBeVisible();
  await swipe(page, item, -140);
  await expect(item).toHaveCount(0);
  await expect(page.getByText("Notification dismissed")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(item).toBeVisible();
  await expect(item.getByText("Unread:")).toBeAttached();
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toBeVisible();

  await swipe(page, page.getByRole("listitem").filter({ hasText: title }), 140);
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
});

test("the inbox page filters by priority and Open goes to the item", async ({ page }, testInfo) => {
  await signIn(page);
  const title = `Synthetic open plan ${testInfo.project.name} ${Date.now()}`;
  await seedNotification(title);
  await page.goto("/notifications");
  await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  const item = page.getByRole("listitem").filter({ hasText: title });
  await expect(item).toBeVisible();
  await page.getByLabel("Priority").selectOption("low");
  await expect(item).toHaveCount(0);
  await page.getByLabel("Priority").selectOption("high");
  await expect(item).toBeVisible();
  await expectCleanPage(page);
  await item.getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL(/\/automations$/);
});

test("rules save at once and a test notification can be sent", async ({ page }) => {
  await signIn(page);
  await page.goto("/notifications/rules");
  await expect(page.getByRole("heading", { name: "Notification rules" })).toBeVisible();
  const card = testCard(page);
  const push = card.getByRole("switch", { name: "Push" });
  const wasOn = (await push.getAttribute("aria-checked")) === "true";
  await push.click();
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(testCard(page).getByRole("switch", { name: "Push" })).toHaveAttribute(
    "aria-checked",
    String(!wasOn),
  );
  await expectCleanPage(page);
  await page.getByRole("button", { name: "Send test notification" }).click();
  // Desktop and phone share one owner, so the other run may have sent one in the last minute.
  await expect(page.getByText(/Test notification sent|A test was just sent/).first()).toBeVisible();
});

test("notification writes need the same origin and a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/notifications")).status()).toBe(401);
  const signIn = await request.post("/api/v1/auth/test-sign-in", { headers: { origin: BASE } });
  expect(signIn.status()).toBe(200);
  const foreign = await request.post("/api/v1/notifications/test", {
    headers: { origin: "https://elsewhere.example" },
  });
  expect(foreign.status()).toBe(403);
  const unknownType = await request.patch("/api/v1/notifications/rules/not_a_type", {
    headers: { origin: BASE },
    data: { push: false },
  });
  expect(unknownType.status()).toBe(404);
  const badEndpoint = await request.post("/api/v1/notifications/push-subscriptions", {
    headers: { origin: BASE },
    data: { endpoint: "http://insecure.example/x", keys: { p256dh: "k", auth: "a" } },
  });
  expect(badEndpoint.status()).toBe(400);
});

test("phones pull the inbox down to refresh it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "pull to refresh is a phone pattern (design 06)");
  await signIn(page);
  await page.goto("/notifications");
  await expect(page.getByRole("tab", { name: "Unread" })).toBeVisible();
  let loads = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && request.url().includes("/api/v1/notifications?")) loads += 1;
  });
  const client = await page.context().newCDPSession(page);
  const x = 180;
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y: 200 }],
  });
  for (let step = 1; step <= 6; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: 200 + step * 30 }],
    });
  }
  await expect(page.getByText("Release to refresh")).toBeVisible();
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => loads).toBeGreaterThan(0);
});
