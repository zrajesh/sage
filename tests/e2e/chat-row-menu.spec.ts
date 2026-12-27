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
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/u);
  await page.getByLabel("Message", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("list", { name: "Messages" }).getByText(`Simulated reply to: ${text}`),
  ).toBeVisible();
}

const conversations = (page: Page) => page.getByRole("region", { name: "Conversations" });

/** Opens the row menu of the chat whose title is `title` and picks `item`. */
async function chooseInRow(page: Page, title: string, item: string) {
  await conversations(page)
    .getByRole("button", { name: `Actions for ${title}` })
    .click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

test("the list row menu renames, pins, archives, restores and deletes a chat", async ({ page }) => {
  const tag = `rowmenu-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const renamed = `${tag} renamed`;
  await startChatWith(page, tag);
  await page.goto("/chat");

  const trigger = conversations(page).getByRole("button", { name: `Actions for ${tag}` });
  await trigger.click();
  const menu = page.getByRole("menu", { name: `Actions for ${tag}` });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Rename",
    "Pin",
    "Move to project",
    "Archive",
    "Delete",
  ]);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await menu.getByRole("menuitem", { name: "Rename" }).click();

  const dialog = page.getByRole("dialog", { name: "Rename chat" });
  const field = dialog.getByLabel("Title");
  await expect(field).toBeFocused();
  await field.fill(renamed);
  await field.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(
    conversations(page).getByRole("link", { name: new RegExp(renamed, "u") }),
  ).toBeVisible();

  await chooseInRow(page, renamed, "Pin");
  await expect(
    page
      .getByRole("list", { name: "Pinned", exact: true })
      .getByRole("link", { name: new RegExp(renamed, "u") }),
  ).toBeVisible();

  // Archiving takes it out of Active (and unpins it); it is restored from Archived.
  await chooseInRow(page, renamed, "Archive");
  await expect(
    conversations(page).getByRole("link", { name: new RegExp(renamed, "u") }),
  ).toHaveCount(0);
  await conversations(page).getByRole("radio", { name: "Archived" }).click();
  await chooseInRow(page, renamed, "Restore");
  await expect(
    conversations(page).getByRole("link", { name: new RegExp(renamed, "u") }),
  ).toHaveCount(0);
  await conversations(page).getByRole("radio", { name: "Active" }).click();
  const row = conversations(page).getByRole("link", { name: new RegExp(renamed, "u") });
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("pinned");

  await chooseInRow(page, renamed, "Delete");
  await page.getByRole("button", { name: "Delete chat" }).click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(row).toHaveCount(0);
});

test("a row menu change to the open chat reaches its header, and deleting it closes it", async ({
  page,
}) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 768,
    "the list shows beside a chat on desktop only",
  );
  const tag = `rowopen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChatWith(page, tag);

  await chooseInRow(page, tag, "Rename");
  const field = page.getByRole("dialog", { name: "Rename chat" }).getByLabel("Title");
  await field.fill(`${tag} new`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: `Rename conversation: ${tag} new` })).toBeVisible();

  await chooseInRow(page, `${tag} new`, "Pin");
  await page.getByRole("button", { name: "Chat actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Unpin", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await chooseInRow(page, `${tag} new`, "Delete");
  await page.getByRole("button", { name: "Delete chat" }).click();
  await expect(page).toHaveURL(/\/chat$/u);
});

test("a refused row action says so and leaves the chat as it was", async ({ page }) => {
  const tag = `rowfail-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChatWith(page, tag);
  await page.goto("/chat");
  const pattern = /\/api\/v1\/conversations\/[0-9a-f-]{36}$/u;
  await page.route(pattern, async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    return route.fulfill({
      status: 500,
      json: { error: { code: "internal", message: "x", requestId: "req_e2e", details: {} } },
    });
  });
  await chooseInRow(page, tag, "Archive");
  await expect(page.getByText("Could not update the chat")).toBeVisible();
  await expect(conversations(page).getByRole("link", { name: new RegExp(tag, "u") })).toBeVisible();
  await page.unroute(pattern);
  await chooseInRow(page, tag, "Delete");
  await page.getByRole("button", { name: "Delete chat" }).click();
  await expect(conversations(page).getByRole("link", { name: new RegExp(tag, "u") })).toHaveCount(
    0,
  );
});
