import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function startChatWith(page: Page, text: string) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await page.getByLabel("Message", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("list", { name: "Messages" }).getByText(`Simulated reply to: ${text}`),
  ).toBeVisible();
}

const headerChip = (page: Page, name: string) =>
  page
    .locator("header")
    .filter({ has: page.getByRole("button", { name: "Chat actions" }) })
    .getByRole("link", { name: `Project: ${name}` });

test("the composer's project chip picks, creates and clears the chat's project", async ({
  page,
}) => {
  const tag = `chip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { request, keyboard } = page;
  await startChatWith(page, tag);
  const existing = `Synthetic orchard ${tag}`;
  const created = await request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name: existing },
  });
  expect(created.status()).toBe(201);

  const chip = page.getByRole("button", { name: "Project: No project. Change project" });
  await chip.click();
  const panel = page.getByRole("dialog", { name: "Chat project" });
  const field = panel.getByRole("combobox", { name: "Project" });
  await expect(field).toBeFocused();
  await expect(panel.getByRole("option", { name: "No project" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const { scrollWidth, clientWidth } = await page.evaluate(() => {
    const { scrollWidth: width, clientWidth: visible } = document.documentElement;
    return { scrollWidth: width, clientWidth: visible };
  });
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);

  // Escape closes the popover and gives focus back to the chip.
  await keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(chip).toBeFocused();

  // Pick with the keyboard: type to filter, Enter picks the first match.
  await keyboard.press("Enter");
  await field.fill(tag);
  await expect(panel.getByRole("option")).toHaveText([existing, `Create project "${tag}"`]);
  await keyboard.press("Enter");
  await expect(panel).toBeHidden();
  await expect(headerChip(page, existing)).toBeVisible();
  const moved = page.getByRole("button", { name: `Project: ${existing}. Change project` });
  await expect(moved).toBeFocused();

  // Create a new project from the typed name.
  const fresh = `Synthetic pond ${tag}`;
  await moved.click();
  await field.fill(fresh);
  await panel.getByRole("option", { name: `Create project "${fresh}"` }).click();
  await expect(headerChip(page, fresh)).toBeVisible();
  await page.reload();
  await expect(headerChip(page, fresh)).toBeVisible();

  // Clear it again.
  await page.getByRole("button", { name: `Project: ${fresh}. Change project` }).click();
  await panel.getByRole("option", { name: "No project" }).click();
  await expect(chip).toBeVisible();
  await expect(page.locator("header").getByRole("link", { name: /^Project:/u })).toHaveCount(0);
});
