import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function noAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

async function createDraft(page: Page, name: string) {
  const response = await page.request.post("/api/v1/automations", {
    headers: { origin: BASE, "idempotency-key": unique() },
    data: {
      name,
      trigger: { type: "schedule", schedule: { frequency: "weekdays", time: "08:00" } },
      action: { type: "create_task", title: "Plan the day" },
    },
  });
  expect(response.status()).toBe(201);
}

/** The table row on wide screens, the card on phones. */
function entryFor(page: Page, name: string): Locator {
  const isWide = (page.viewportSize()?.width ?? 0) >= 768;
  const container = isWide
    ? page.getByRole("table")
    : page.getByRole("list", { name: "Automations" });
  return container.locator(isWide ? "tr" : "li").filter({
    has: page.getByRole("link", { name, exact: true }),
  });
}

test("automations need a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/automations")).status()).toBe(401);
});

test("an automation is turned on, duplicated as a draft and deleted from its menu", async ({
  page,
}) => {
  const name = `Morning plan ${unique()}`;
  await signIn(page);
  await createDraft(page, name);
  await page.goto("/automations");
  await expect(page.getByRole("heading", { name: "Automations", level: 1 })).toBeVisible();

  const entry = entryFor(page, name);
  await expect(entry.getByText("Every weekday at 08:00", { exact: false })).toBeVisible();
  const toggle = entry.getByRole("switch");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await noAxeViolations(page);

  const more = entry.getByRole("button", { name: `More actions for ${name}` });
  await more.click();
  const menu = page.getByRole("menu", { name: `More actions for ${name}` });
  await expect(menu.getByRole("menuitem")).toHaveText(["Edit", "Duplicate", "Delete"]);
  await expect(menu.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await noAxeViolations(page);
  await menu.getByRole("menuitem", { name: "Duplicate" }).click();
  const copy = entryFor(page, `${name} (copy)`);
  await expect(copy).toBeVisible();
  await expect(copy.getByRole("switch")).toHaveAttribute("aria-checked", "false");

  await copy.getByRole("button", { name: `More actions for ${name} (copy)` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this automation?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Delete automation" }).click();
  await expect(copy).toHaveCount(0);
  await expect(entry).toBeVisible();
});

test("the row menu works from the keyboard and returns focus", async ({ page }) => {
  const name = `Keyboard plan ${unique()}`;
  await signIn(page);
  await createDraft(page, name);
  await page.goto("/automations");
  const more = entryFor(page, name).getByRole("button", { name: `More actions for ${name}` });
  await more.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(menu.getByRole("menuitem", { name: "Delete" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole("heading", { name: "Automations", level: 1 }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
});
