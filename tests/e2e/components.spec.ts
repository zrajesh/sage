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
