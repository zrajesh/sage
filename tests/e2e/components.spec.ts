import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const BASE = "http://localhost:3201/dev/components";

for (const scheme of ["light", "dark"] as const) {
  test(`gallery has no accessibility violations (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(BASE);
    await expect(page.getByRole("heading", { name: "Components" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  });
}

test("confirm dialog focuses Cancel, closes on Escape and returns focus", async ({ page }) => {
  await page.goto(BASE);
  const opener = page.getByRole("button", { name: "Open confirm" });
  await opener.click();
  await expect(page.getByRole("dialog", { name: "Delete project?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(opener).toBeFocused();
});

test("toast announces and dismisses", async ({ page }) => {
  await page.goto(BASE);
  await page.getByRole("button", { name: "Show toast" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeHidden();
});

test("a plain toast leaves after 5 s, paused while pointed at; an Undo toast stays", async ({
  page,
}) => {
  const { clock, mouse } = page;
  await clock.install();
  await page.goto(BASE);
  await page.getByRole("button", { name: "Show undo toast" }).click();
  await page.getByRole("button", { name: "Show toast" }).click();
  const saved = page.getByRole("status").filter({ hasText: "Saved" });
  const undo = page.getByRole("status").filter({ hasText: "Task completed" });
  await saved.hover();
  await clock.runFor(8000);
  await expect(saved).toBeVisible();
  await mouse.move(0, 0);
  await clock.runFor(5500);
  await expect(saved).toBeHidden();
  await clock.runFor(60_000);
  await expect(undo).toBeVisible();
  await undo.getByRole("button", { name: "Undo" }).click();
  await expect(undo).toBeHidden();
});

test("approval card does not autofocus Approve", async ({ page }) => {
  await page.goto(BASE);
  await expect(page.getByRole("button", { name: "Approve" })).not.toBeFocused();
});

test("tabs and segmented control move with arrow keys; switch toggles", async ({ page }) => {
  await page.goto(BASE);
  const unread = page.getByRole("tab", { name: "Unread" });
  await page.getByRole("tab", { name: "All" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(unread).toHaveAttribute("aria-selected", "true");
  await expect(unread).toBeFocused();
  const toggle = page.getByRole("switch", { name: "Daily briefing" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "Compact" }).click();
  await expect(page.getByRole("radio", { name: "Compact" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
});

test("combobox filters, moves with arrow keys, picks with Enter and creates", async ({ page }) => {
  await page.goto(BASE);
  const field = page.getByRole("combobox", { name: "Project" }).first();
  await field.fill("gar");
  const list = page.getByRole("listbox", { name: "Project" });
  await expect(list.getByRole("option")).toHaveText([
    "Garden",
    "Garage sale",
    'Create project "gar"',
  ]);
  await page.keyboard.press("ArrowDown");
  await expect(field).toBeFocused();
  const second = list.getByRole("option", { name: "Garage sale" });
  await expect(field).toHaveAttribute(
    "aria-activedescendant",
    (await second.getAttribute("id")) ?? "",
  );
  await page.keyboard.press("Enter");
  await expect(page.getByText("Chosen: Garage sale")).toBeVisible();
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await field.fill("Boat");
  await page.keyboard.press("Escape");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(field).toHaveValue("Boat");
  await page.keyboard.press("ArrowDown");
  await list.getByRole("option", { name: 'Create project "Boat"' }).click();
  await expect(page.getByText("Chosen: Boat")).toBeVisible();
});

test("popover opens on its trigger, picks, and Escape returns focus", async ({ page }) => {
  await page.goto(BASE);
  const trigger = page.getByRole("button", { name: "No project" });
  await trigger.click();
  const panel = page.getByRole("dialog", { name: "Choose a project" });
  await expect(panel.getByRole("combobox")).toBeFocused();
  const { violations } = await new AxeBuilder({ page }).include("[role=dialog]").analyze();
  expect(violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await panel.getByRole("option", { name: "Taxes" }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole("button", { name: "Taxes" })).toBeFocused();
});

test("table sorts by a column and scrolls sideways inside itself", async ({ page }) => {
  await page.goto(BASE);
  const table = page.getByRole("table", { name: "Sample runs" });
  const header = table.getByRole("columnheader", { name: "Tokens" });
  const firstRun = table.getByRole("rowheader").first();
  await expect(header).toHaveAttribute("aria-sort", "none");
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await expect(firstRun).toHaveText("Inbox triage");
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect(firstRun).toHaveText("Weekly review");
  const region = page.getByRole("region", { name: "Sample runs" });
  const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(pageWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  const isWide = await region.evaluate(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth);
  if (isWide) {
    await region.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  }
  const { violations } = await new AxeBuilder({ page }).include("main").analyze();
  expect(violations).toEqual([]);
});
