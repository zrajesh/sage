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

async function chooseInHeader(page: Page, item: string) {
  await page.getByRole("button", { name: "Chat actions" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

test("the sidebar lists pinned and recent chats and follows a pin", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 640, "the sidebar is a wide-screen layout");
  const tag = `sidebar-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChatWith(page, tag);
  const chatUrl = page.url();
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  const recent = sidebar.getByRole("list", { name: "Recent chats" });
  const pinned = sidebar.getByRole("list", { name: "Pinned chats" });

  // The first message names the chat; the sidebar follows without a reload.
  const recentLink = recent.getByRole("link", { name: tag });
  await expect(recentLink).toBeVisible();
  await expect(recentLink).toHaveAttribute("aria-current", "page");
  await expect(sidebar.getByRole("link", { name: "View all chats" })).toHaveAttribute(
    "href",
    "/chat",
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  // Pinning moves it from Recent to Pinned without a reload; unpinning moves it back.
  await chooseInHeader(page, "Pin");
  await expect(pinned.getByRole("link", { name: tag })).toBeVisible();
  await expect(recent.getByRole("link", { name: tag })).toHaveCount(0);
  await chooseInHeader(page, "Unpin");
  await expect(recent.getByRole("link", { name: tag })).toBeVisible();

  // The lists are links: one opens its chat from another page.
  await page.goto("/tasks");
  await recent.getByRole("link", { name: tag }).click();
  await expect(page).toHaveURL(chatUrl);

  // The collapsed rail has no room for titles: the lists leave it.
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(recent).toHaveCount(0);
});

test("phones get no sidebar chat lists and make no request for them", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 640, "phones only");
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
  const listRequests: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (url.includes("/api/v1/conversations?limit=8")) listRequests.push(url);
  });
  await page.goto("/tasks");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("list", { name: "Recent chats" })).toHaveCount(0);
  expect(listRequests).toEqual([]);
});
