import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

type Counts = {
  tasksDueToday: number;
  memoriesToReview: number;
  failedRuns: number;
  pendingApprovals: number;
  unreadNotifications: number;
  workingRuns: number;
};

const COUNTS: Counts = {
  tasksDueToday: 3,
  memoriesToReview: 120,
  failedRuns: 1,
  pendingApprovals: 2,
  unreadNotifications: 1,
  workingRuns: 0,
};

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/** Every test shares one owner, so the screens' counts are fixed here instead of seeded. */
async function serveCounts(page: Page, counts: () => Counts) {
  await page.route("**/api/v1/attention", (route) => route.fulfill({ json: counts() }));
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;

test("the attention endpoint answers the owner only, with whole counts", async ({ page }) => {
  expect((await page.request.get("/api/v1/attention")).status()).toBe(401);
  await signIn(page);
  const response = await page.request.get("/api/v1/attention");
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  expect(body).toEqual({
    tasksDueToday: expect.any(Number),
    memoriesToReview: expect.any(Number),
    failedRuns: expect.any(Number),
    pendingApprovals: expect.any(Number),
    unreadNotifications: expect.any(Number),
    workingRuns: expect.any(Number),
  });
});

test("the sidebar and top bar show what waits, and a new approval pulses", async ({ page }) => {
  test.skip(isPhone(page), "the sidebar is a wide-screen layout");
  let counts = COUNTS;
  await signIn(page);
  await serveCounts(page, () => counts);
  await page.goto("/settings");
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  await expect(sidebar.getByRole("link", { name: /^Tasks\W+3 due today$/u })).toBeVisible();
  const memory = sidebar.getByRole("link", { name: /^Memory\W+120 to review$/u });
  await expect(memory).toContainText("99+");
  await expect(
    sidebar.getByRole("link", { name: /^Activity\W+1 failed in the last day$/u }),
  ).toBeVisible();
  // Nothing to count shows no badge.
  await expect(sidebar.getByRole("link", { name: "Projects", exact: true })).toBeVisible();
  const approvals = page.getByRole("button", { name: /^Approvals\W+2 waiting$/u });
  await expect(approvals).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications, unread" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  // A new approval: the count follows on navigation and its badge pulses once.
  counts = { ...COUNTS, pendingApprovals: 3 };
  await sidebar.getByRole("link", { name: /^Projects/u }).click();
  const risen = page.getByRole("button", { name: /^Approvals\W+3 waiting$/u });
  await expect(risen).toBeVisible();
  await expect(risen.locator(".animate-badge-pulse")).toHaveCount(1);

  // The rail keeps the counts in the names and as a dot over the icon.
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(sidebar.getByRole("link", { name: /^Tasks\W+3 due today$/u })).toBeVisible();

  // Every count gone: no badge left anywhere.
  counts = { ...COUNTS, tasksDueToday: 0, memoriesToReview: 0, failedRuns: 0, pendingApprovals: 0 };
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await sidebar.getByRole("link", { name: /^Tasks/u }).click();
  await expect(sidebar.getByRole("link", { name: "Tasks", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approvals", exact: true })).toBeVisible();
});

test("phones show counts on the bottom bar, the top bar and in More", async ({ page }) => {
  test.skip(!isPhone(page), "phones only");
  await signIn(page);
  await serveCounts(page, () => COUNTS);
  await page.goto("/settings");
  const bar = page.getByRole("navigation", { name: "Main" });
  await expect(bar.getByRole("link", { name: /^Tasks\W+3 due today$/u })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Approvals\W+2 waiting$/u })).toBeVisible();
  await bar.getByRole("button", { name: "More" }).click();
  const more = page.getByRole("navigation", { name: "More destinations" });
  await expect(more.getByRole("link", { name: /^Memory\W+120 to review$/u })).toBeVisible();
  await expect(
    more.getByRole("link", { name: /^Activity\W+1 failed in the last day$/u }),
  ).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
});
