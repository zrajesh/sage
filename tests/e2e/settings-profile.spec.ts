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

/**
 * Name, time zone and working hours are shared by every test of the one test owner (Home, tasks
 * and briefings read them), so these tests answer those saves themselves; the role is safe to
 * change for real and is restored. The service is covered by integration tests.
 */
const record = z.record(z.string(), z.unknown());
const BASELINE = {
  displayName: "Test owner",
  role: "",
  timeZone: "UTC",
  workStart: "09:00",
  workEnd: "17:00",
  answerLength: "balanced",
  tones: [],
};

async function answerSaves(page: Page, status: number): Promise<unknown[]> {
  const bodies: unknown[] = [];
  await page.route("**/api/v1/settings/profile", async (route) => {
    const request = route.request();
    if (request.method() !== "PATCH") {
      await route.fallback();
      return;
    }
    const body = record.parse(request.postDataJSON());
    bodies.push(body);
    await route.fulfill(
      status === 200
        ? { status, json: { ...BASELINE, ...body } }
        : { status, json: { error: { message: "failed" } } },
    );
  });
  return bodies;
}

test.describe.configure({ mode: "serial" });

test("the role saves when the field is left, says Saved and stays after a reload", async ({
  page,
  isMobile,
}) => {
  // One real save at a time: the phone project would race this one on the shared test owner.
  test.skip(isMobile, "the real save runs once, on desktop");
  await signIn(page);
  await page.goto("/settings");
  const role = page.getByLabel("Role");
  await expect(role).toBeVisible();
  const before = await role.inputValue();
  const next = `Tester ${Date.now().toString()}`;
  await role.fill(next);
  await role.press("Tab");
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toHaveCount(0, {
    timeout: 5000,
  });
  await page.reload();
  await expect(page.getByLabel("Role")).toHaveValue(next);
  const restored = await page.request.patch("/api/v1/settings/profile", {
    headers: { origin: BASE },
    data: { role: before },
  });
  expect(restored.ok()).toBe(true);
});

test("an empty name is not saved and the field says why", async ({ page }) => {
  await signIn(page);
  const bodies = await answerSaves(page, 200);
  await page.goto("/settings");
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("");
  await name.press("Tab");
  await expect(page.getByText("Enter your name.")).toBeVisible();
  expect(bodies).toEqual([]);
});

test("time zone, working hours and answer style save one field at a time", async ({ page }) => {
  await signIn(page);
  const bodies = await answerSaves(page, 200);
  await page.goto("/settings");
  await page.getByLabel("Time zone").selectOption("Asia/Tokyo");
  await expect.poll(() => bodies.length).toBe(1);
  await page.getByLabel("Work starts").fill("08:15");
  // Tab moves between the time segments first, so leave the field directly.
  await page.getByLabel("Work starts").blur();
  await expect.poll(() => bodies.length).toBe(2);
  await page.getByRole("radio", { name: "Detailed" }).click();
  await expect.poll(() => bodies.length).toBe(3);
  await page.getByRole("button", { name: "Warm" }).click();
  await expect.poll(() => bodies.length).toBe(4);
  expect(bodies.slice(0, 3)).toEqual([
    { timeZone: "Asia/Tokyo" },
    { workStart: "08:15" },
    { answerLength: "detailed" },
  ]);
  expect(bodies[3]).toHaveProperty("tones");
});

test("a failed save says so and shows the saved choice again", async ({ page }) => {
  await signIn(page);
  await answerSaves(page, 500);
  await page.goto("/settings");
  const short = page.getByRole("radio", { name: "Short" });
  const wasChecked = await short.getAttribute("aria-checked");
  await page.getByRole("radio", { name: wasChecked === "true" ? "Detailed" : "Short" }).click();
  await expect(page.getByText("Could not save. Try again.").first()).toBeVisible();
  await expect(short).toHaveAttribute("aria-checked", wasChecked ?? "false");
});

test("Settings shows notification delivery with a test notification and the rules link", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 2, name: "Notifications" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Quiet hours" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send test notification" })).toBeVisible();
  await page.getByRole("link", { name: "Choose channels for each kind of notification" }).click();
  await expect(page).toHaveURL(/\/notifications\/rules$/u);
});

test("the profile and notification sections have no accessibility violations", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByLabel("Role")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Quiet hours" })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
