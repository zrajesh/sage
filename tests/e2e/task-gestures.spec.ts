import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function createTask(page: Page, title: string) {
  const response = await page.request.post("/api/v1/tasks", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { title },
  });
  expect(response.status()).toBe(201);
}

/** Real touch input through the browser, so the row sees pointer events of type "touch". */
async function touch(page: Page, row: Locator, path: { dx: number; holdMs?: number }) {
  const { dx, holdMs = 0 } = path;
  // Centred, so the phone bottom bar and the floating button never cover the touch point.
  await row.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  const box = await row.boundingBox();
  if (box === null) throw new Error("row is not on screen");
  const { x: left, y: top, width, height } = box;
  const [x, y] = [left + width / 2, top + height / 2];
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  if (holdMs > 0) await page.waitForTimeout(holdMs);
  for (let step = 1; step <= 5; step += 1) {
    const point = { x: x + (dx * step) / 5, y };
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test("phones complete a task by swiping right and reach its actions by swipe, press or More", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "touch gestures are a phone pattern (design 06)");
  const done = `Water plants ${unique()}`;
  const other = `Return library book ${unique()}`;
  await signIn(page);
  await createTask(page, done);
  await createTask(page, other);
  await page.goto("/tasks");
  const row = (title: string) => page.getByRole("listitem").filter({ hasText: title });
  await expect(row(done)).toBeVisible();
  // The list arrives with the page (ADR-147); touch handlers attach on hydration.
  await page.waitForLoadState("networkidle");

  await touch(page, row(done), { dx: 120 });
  await expect(page.getByText(`Completed: ${done}`)).toBeVisible();
  await expect(row(done)).toBeHidden();

  const sheet = page.getByRole("dialog", { name: other });
  await touch(page, row(other), { dx: -120 });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  await touch(page, row(other), { dx: 0, holdMs: 700 });
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL(/\/tasks$/);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: `More actions: ${other}` }).click();
  await sheet.getByRole("button", { name: "Delete task" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete this task?" });
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await confirm.getByRole("button", { name: "Delete task" }).click();
  await expect(page.getByText(`Deleted: ${other}`)).toBeVisible();
  await expect(row(other)).toBeHidden();
});

test("desktop rows keep their plain layout without a More button", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop only");
  const title = `Desk row ${unique()}`;
  await signIn(page);
  await createTask(page, title);
  await page.goto("/tasks");
  await expect(page.getByRole("button", { name: title })).toBeVisible();
  await expect(page.getByRole("button", { name: `More actions: ${title}` })).toBeHidden();
});

test("phones pull the task list down to refresh it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "pull to refresh is a phone pattern (design 06)");
  await signIn(page);
  await page.goto("/tasks");
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Inbox" })).toBeVisible();
  await page.waitForLoadState("networkidle"); // touch handlers attach on hydration
  let listLoads = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && request.url().includes("/api/v1/tasks?")) listLoads += 1;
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
  await expect(page.getByText("Release to refresh")).toBeHidden();
  await expect.poll(() => listLoads).toBeGreaterThan(0);
});
