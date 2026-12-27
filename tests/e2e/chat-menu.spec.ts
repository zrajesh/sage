import { readFile } from "node:fs/promises";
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

/** The conversation header, told apart from the app's top bar by its menu. */
const chatHeader = (page: Page) =>
  page.locator("header").filter({ has: page.getByRole("button", { name: "Chat actions" }) });

async function choose(page: Page, item: string) {
  await page.getByRole("button", { name: "Chat actions" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

test("the chat menu pins a chat into the Pinned group, exports it and deletes it", async ({
  page,
}) => {
  const tag = `pinme-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChatWith(page, tag);
  const chatUrl = page.url();

  await page.getByRole("button", { name: "Chat actions" }).click();
  const menu = page.getByRole("menu", { name: "Chat actions" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Rename",
    "Pin",
    "Move to project",
    "Export as Markdown",
    "Archive",
    "Delete",
  ]);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await menu.getByRole("menuitem", { name: "Pin" }).click();
  await expect(chatHeader(page).getByText("Pinned")).toBeAttached();

  // The list shows it under Pinned, apart from the other chats.
  await page.goto("/chat");
  const pinned = page.getByRole("list", { name: "Pinned", exact: true });
  await expect(pinned.getByRole("link", { name: new RegExp(tag, "u") })).toBeVisible();
  await expect(
    page
      .getByRole("list", { name: "Recent", exact: true })
      .getByRole("link", { name: new RegExp(tag, "u") }),
  ).toHaveCount(0);
  await page.goto(chatUrl);

  const downloading = page.waitForEvent("download");
  await choose(page, "Export as Markdown");
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`${tag}.md`);
  const text = await readFile(await download.path(), "utf8");
  expect(text).toBe(`# ${tag}\n\n## You\n\n${tag}\n\n## Sage\n\nSimulated reply to: ${tag}\n`);

  await choose(page, "Unpin");
  await expect(chatHeader(page).getByText("Pinned")).toHaveCount(0);
  await choose(page, "Delete");
  await page.getByRole("button", { name: "Delete chat" }).click();
  await expect(page).toHaveURL(/\/chat$/u);
});

test("a refused pin says why and leaves the chat unpinned", async ({ page }) => {
  const tag = `pinlimit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChatWith(page, tag);
  await page.route(/\/api\/v1\/conversations\/[0-9a-f-]{36}$/u, async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    return route.fulfill({
      status: 409,
      json: { error: { code: "pin_limit", message: "x", requestId: "req_e2e", details: {} } },
    });
  });
  await choose(page, "Pin");
  await expect(page.getByText("You can pin up to 5 chats. Unpin one first.")).toBeVisible();
  await page.unroute(/\/api\/v1\/conversations\/[0-9a-f-]{36}$/u);
  await page.getByRole("button", { name: "Chat actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Pin", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await choose(page, "Delete");
  await page.getByRole("button", { name: "Delete chat" }).click();
  await expect(page).toHaveURL(/\/chat$/u);
});

test("Move to project puts the chat in a project, shows its chip and takes it out again", async ({
  page,
}) => {
  const tag = `moveme-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChatWith(page, tag);
  const chatUrl = page.url();
  const projectName = `Synthetic garden ${tag}`;
  const created = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name: projectName },
  });
  expect(created.status()).toBe(201);

  await choose(page, "Move to project");
  const dialog = page.getByRole("dialog", { name: "Move to project" });
  await expect(dialog.getByRole("button", { name: "Move chat" })).toBeDisabled();
  await dialog.getByLabel("Project").selectOption({ label: projectName });
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await dialog.getByRole("button", { name: "Move chat" }).click();
  await expect(dialog).toHaveCount(0);
  const chip = chatHeader(page).getByRole("link", { name: `Project: ${projectName}` });
  await expect(chip).toBeVisible();

  // The list row carries the project, and the move was saved.
  await page.goto("/chat");
  await expect(
    page
      .getByRole("region", { name: "Conversations" })
      .getByRole("link", { name: new RegExp(tag, "u") }),
  ).toContainText(projectName);
  await page.goto(chatUrl);
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/u);
  await page.goto(chatUrl);

  await choose(page, "Move to project");
  await dialog.getByLabel("Project").selectOption({ label: "No project" });
  await dialog.getByRole("button", { name: "Move chat" }).click();
  await expect(chatHeader(page).getByRole("link", { name: /^Project:/u })).toHaveCount(0);
  await choose(page, "Delete");
  await page.getByRole("button", { name: "Delete chat" }).click();
  await expect(page).toHaveURL(/\/chat$/u);
});
