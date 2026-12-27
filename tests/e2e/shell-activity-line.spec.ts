import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const IDLE = {
  tasksDueToday: 0,
  memoriesToReview: 0,
  failedRuns: 0,
  pendingApprovals: 0,
  unreadNotifications: 0,
  workingRuns: 0,
};

const RUN_A = "0193f000-0000-7000-8000-00000000000a";
const RUN_B = "0193f000-0000-7000-8000-00000000000b";

function runOf(id: string, driver: string, status: string) {
  return {
    id,
    conversationId: null,
    driver,
    status,
    errorCode: null,
    createdAt: new Date(Date.now() - 95_000).toISOString(),
    inputTokens: 10,
    outputTokens: 5,
    stepCount: 2,
    profile: driver === "workflow" ? "research" : "general",
    parentRunId: null,
  };
}

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/** Every test shares one owner, so the working count and the runs are fixed here. */
async function serveWork(page: Page, working: () => number) {
  await page.route("**/api/v1/attention", (route) =>
    route.fulfill({ json: { ...IDLE, workingRuns: working() } }),
  );
  await page.route("**/api/v1/activity?filter=running*", (route) =>
    route.fulfill({
      json: {
        items: [runOf(RUN_A, "workflow", "running"), runOf(RUN_B, "stream", "awaiting_approval")],
        nextCursor: null,
      },
    }),
  );
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;
const line = (page: Page) => page.getByTestId("activity-line");

test("the line runs while work is going and goes when it finishes", async ({ page }) => {
  let working = 0;
  await signIn(page);
  await serveWork(page, () => working);
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: /^Approvals/u })).toBeVisible();
  await expect(line(page)).toHaveCount(0);

  // A saved chat message starts a reply run; navigation reads the count too.
  working = 2;
  await page.evaluate(() => window.dispatchEvent(new Event("sage:chats-changed")));
  await expect(line(page)).toBeAttached();
  const none = { y: 0, height: 0 };
  const { y, height } = (await line(page).boundingBox()) ?? none;
  const { y: barY, height: barHeight } = (await page.getByRole("banner").boundingBox()) ?? none;
  expect(height).toBeCloseTo(2, 0);
  // The line sits on the top bar's lower edge.
  expect(Math.abs(y + height - (barY + barHeight))).toBeLessThanOrEqual(1);
  await expect(
    page.getByRole(isPhone(page) ? "link" : "button", { name: "Running work, 2 working" }),
  ).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);

  // While work goes the counts are read again, so the line leaves without a navigation.
  working = 0;
  await expect(line(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByRole("button", { name: /^Running work/u })).toHaveCount(0);
});

test("the running-work popover lists unfinished runs and links to them", async ({ page }) => {
  test.skip(isPhone(page), "phones go to Activity instead");
  await signIn(page);
  await serveWork(page, () => 2);
  await page.goto("/settings");
  const trigger = page.getByRole("button", { name: "Running work, 2 working" });
  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  const panel = page.getByRole("dialog", { name: "Running work" });
  const rows = panel.getByRole("list", { name: "Running work" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Research work");
  await expect(rows.first()).toContainText(/Running for 1 min \d+ s/u);
  await expect(rows.nth(1)).toContainText("Chat reply");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await panel.getByRole("link", { name: "Research work" }).click();
  await expect(page).toHaveURL(new RegExp(`/activity/runs/${RUN_A}$`, "u"));
  await trigger.click();
  await page
    .getByRole("dialog", { name: "Running work" })
    .getByRole("link", { name: "Open activity" })
    .click();
  await expect(page).toHaveURL(/\/activity$/u);
});

test("on phones the count leads to Activity", async ({ page }) => {
  test.skip(!isPhone(page), "phones only");
  await signIn(page);
  await serveWork(page, () => 1);
  await page.goto("/settings");
  const link = page.getByRole("link", { name: "Running work, 1 working" });
  await expect(link).toBeVisible();
  const box = await link.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await link.click();
  await expect(page).toHaveURL(/\/activity$/u);
});

test("with reduced motion the line holds still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  await serveWork(page, () => 1);
  await page.goto("/settings");
  const sweep = line(page).locator("span");
  await expect(sweep).toBeAttached();
  expect(await sweep.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
});

test("at the narrowest wide layout the top bar still fits with the button", async ({ page }) => {
  test.skip(isPhone(page), "the wide top bar only");
  await page.setViewportSize({ width: 640, height: 400 });
  await signIn(page);
  await serveWork(page, () => 3);
  for (const path of ["/capture", "/automations", "/notifications"]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Running work, 3 working" })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBeLessThanOrEqual(640);
  }
});
