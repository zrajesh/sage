import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("the collapsed rail names each item in a tooltip after a rest or on keyboard focus", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) < 640, "the rail is a wide-screen layout");
  const { request, keyboard, mouse } = page;
  const response = await request.post("/api/v1/auth/test-sign-in", { headers: { origin: BASE } });
  expect(response.status()).toBe(200);
  await page.goto("/");
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  const tasksTip = sidebar.locator('[aria-hidden="true"]', { hasText: /^Tasks$/u });

  // Expanded, the labels show and no tooltip is rendered.
  await expect(tasksTip).toHaveCount(0);
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  const tasks = sidebar.getByRole("link", { name: "Tasks" });
  await expect(tasks).toBeVisible();
  // In the rail the logo and the expand button sit one above the other, inside the rail.
  const expand = sidebar.getByRole("button", { name: "Expand sidebar" });
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  const edges = (locator: Locator) =>
    locator.evaluate((element) => {
      const { top, bottom, right } = element.getBoundingClientRect();
      return { top, bottom, right };
    });
  const logo = await edges(sidebar.getByRole("link", { name: "Sage home" }));
  const { top: buttonTop, right: buttonRight } = await edges(expand);
  const rail = await edges(sidebar);
  expect(buttonTop).toBeGreaterThanOrEqual(logo.bottom);
  expect(buttonRight).toBeLessThanOrEqual(rail.right);

  await tasks.hover();
  await expect(tasksTip).toBeVisible();
  await keyboard.press("Escape");
  await expect(tasksTip).toBeHidden();
  await mouse.move(600, 400);

  await tasks.focus();
  await keyboard.press("Shift+Tab");
  await keyboard.press("Tab");
  await expect(tasks).toBeFocused();
  await expect(tasksTip).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await keyboard.press("Tab");
  await expect(tasksTip).toBeHidden();

  await expand.click();
  await expect(page.getByRole("button", { name: "Collapse sidebar" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(tasksTip).toHaveCount(0);
});
