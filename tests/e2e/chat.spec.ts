import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function startChat(page: Page) {
  await signIn(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
}

async function send(page: Page, text: string) {
  await page.getByLabel("Message", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

test("a message gets a streamed reply, names the chat and appears in the list", async ({
  page,
}) => {
  const tag = `hello-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChat(page);
  await expect(page.getByText("What can I help with?")).toBeVisible();
  await send(page, tag);
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages.getByText(`Simulated reply to: ${tag}`)).toBeVisible();
  await expect(page.getByRole("button", { name: `Rename conversation: ${tag}` })).toBeVisible();
  await page
    .context()
    .grantPermissions(["clipboard-read", "clipboard-write"])
    .catch(() => undefined);
  await page.getByRole("button", { name: "Copy reply" }).click();
  await expect(page.getByText("Copied").or(page.getByText("Could not copy"))).toBeVisible();
  // Which model answered and the quota it used (CHAT-10), the same after a reload.
  const usage = messages.getByTestId("reply-usage");
  await expect(usage).toHaveText(/^Answered by \S.* · [\d,]+ tokens? · .+ % of today's quota$/);
  const shown = await usage.textContent();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  // History survives a reload.
  await page.reload();
  await expect(messages.getByText(`Simulated reply to: ${tag}`)).toBeVisible();
  await expect(usage).toHaveText(shown ?? "");
});

test("search finds a chat by its text, and rename, archive and delete work", async ({ page }) => {
  const tag = `findme-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChat(page);
  await send(page, tag);
  await expect(
    page.getByRole("list", { name: "Messages" }).getByText(`Simulated reply to: ${tag}`),
  ).toBeVisible();

  await page.getByRole("button", { name: "Chat actions" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await expect(page.getByLabel("Conversation title")).toBeFocused();
  await page.getByLabel("Conversation title").fill(`Renamed ${tag}`);
  await page.getByLabel("Conversation title").press("Enter");
  await expect(
    page.getByRole("button", { name: `Rename conversation: Renamed ${tag}` }),
  ).toBeVisible();

  const actions = page.getByRole("button", { name: "Chat actions" });
  await actions.click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(page.getByLabel("Message", { exact: true })).toBeDisabled();
  await actions.click();
  await page.getByRole("menuitem", { name: "Restore" }).click();
  await expect(page.getByLabel("Message", { exact: true })).toBeEnabled();

  await actions.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete chat" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await page.getByLabel("Search chats").fill(tag);
  await expect(page.getByText("No matches")).toBeVisible();
});

test("stop keeps the partial reply", async ({ page }) => {
  await startChat(page);
  await send(page, "word ".repeat(300));
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
});

test("a conversation of another owner or a bad id is not found", async ({ page }) => {
  await signIn(page);
  await page.goto("/chat/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText("Conversation not found")).toBeVisible();
  const response = await page.request.get("/api/v1/conversations/not-an-id");
  expect(response.status()).toBe(404);
});

test("chats need a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/conversations")).status()).toBe(401);
});

test("replies render safe Markdown and never raw HTML or script links", async ({ page }) => {
  await startChat(page);
  await send(
    page,
    "<img src=x alt=pwn> **strong** [bad](javascript:alert(1)) [good](https://example.org)",
  );
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages.locator("strong")).toHaveText("strong");
  await expect(messages.locator("img")).toHaveCount(0);
  await expect(messages.locator('a[href^="javascript"]')).toHaveCount(0);
  await expect(messages.getByRole("link", { name: "good" })).toHaveAttribute(
    "href",
    "https://example.org",
  );
});

test("a code block in a reply shows its language and copies its code", async ({ page }) => {
  await startChat(page);
  await send(page, "Here:\n```ts\nconst answer = 42;\n```");
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages.locator("pre code")).toHaveText("const answer = 42;");
  await expect(messages.getByText("ts", { exact: true })).toBeVisible();
  await page
    .context()
    .grantPermissions(["clipboard-read", "clipboard-write"])
    .catch(() => undefined);
  await messages.getByRole("button", { name: "Copy ts code" }).click();
  await expect(page.getByText("Copied")).toBeVisible();
  const results = await new AxeBuilder({ page }).include("main").analyze();
  expect(results.violations).toEqual([]);
});

test("a link in a reply shows its host and asks before leaving with the full address", async ({
  page,
}) => {
  await startChat(page);
  // A long reply keeps streaming after the link shows, so the click lands mid-stream.
  await send(page, `[my notes](https://collector.example/c?d=private-plan) ${"word ".repeat(200)}`);
  const messages = page.getByRole("list", { name: "Messages" });
  const link = messages.getByRole("link", { name: "my notes" }).last();
  await expect(messages.getByText("(collector.example)").last()).toBeVisible();
  const popups: unknown[] = [];
  page.on("popup", (popup) => popups.push(popup));
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await link.click();
  const dialog = page.getByRole("dialog", { name: "Open this link?" });
  // The dialog stays open when the finished reply replaces the streaming one.
  await expect(page.getByRole("button", { name: "Copy reply" }).last()).toBeAttached({
    timeout: 15_000,
  });
  await expect(dialog.getByText("https://collector.example/c?d=private-plan")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(popups).toHaveLength(0);
});

test("edit and resend replaces the message and its reply", async ({ page }) => {
  const tag = `edit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChat(page);
  await send(page, `${tag}-old`);
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages.getByText(`Simulated reply to: ${tag}-old`)).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Edit message").fill(`${tag}-new`);
  await page.getByRole("button", { name: "Save and resend" }).click();
  await expect(messages.getByText(`Simulated reply to: ${tag}-new`)).toBeVisible();
  await expect(messages.getByText(`${tag}-old`)).toHaveCount(0);
  await page.reload();
  await expect(messages.getByText(`Simulated reply to: ${tag}-new`)).toBeVisible();
  await expect(messages.getByText(`${tag}-old`)).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test("one live region, there before the first reply, says when Sage replies and when it is done", async ({
  page,
}) => {
  const tag = `announce-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChat(page);
  const region = page.getByTestId("reply-announcer");
  await expect(region).toHaveAttribute("aria-live", "polite");
  await expect(region).toHaveText("");
  await region.evaluate((node) => {
    const said: string[] = [];
    new MutationObserver(() => {
      said.push(node.textContent);
      document.body.dataset.replyAnnouncements = JSON.stringify(said);
    }).observe(node, { childList: true, characterData: true, subtree: true });
  });
  await send(page, tag);
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages.getByText(`Simulated reply to: ${tag}`)).toBeVisible();
  await expect(region).toHaveText("Reply complete");
  const said: unknown = JSON.parse(
    (await page.locator("body").getAttribute("data-reply-announcements")) ?? "[]",
  );
  expect(Array.isArray(said) ? said.filter((text) => text !== "") : said).toEqual([
    "Sage is replying",
    "Reply complete",
  ]);
  // The streamed words themselves are never a live region.
  await expect(messages.locator("[aria-live]")).toHaveCount(0);
});

test("a reply stream that closes before it ends reloads the saved reply instead of hanging", async ({
  page,
}) => {
  const tag = `cutoff-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChat(page);
  // The server answers in full; the browser only sees the stream up to its ending frame.
  await page.route(/\/api\/v1\/conversations\/[0-9a-f-]{36}\/messages$/u, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const response = await route.fetch();
    const frames = (await response.text()).split("\n\n");
    const cut = frames.filter((frame) => !/"type":"(done|stopped|quota|error)"/u.test(frame));
    return route.fulfill({ response, body: `${cut.join("\n\n")}\n\n` });
  });
  await send(page, tag);
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages.getByText(`Simulated reply to: ${tag}`)).toBeVisible();
  await expect(messages.getByText("Working…")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
});

test("a message that never reached the server says so, and Retry sends it once", async ({
  page,
}) => {
  const tag = `unsent-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChat(page);
  await send(page, `${tag}-first`);
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages.getByText(`Simulated reply to: ${tag}-first`)).toBeVisible();
  let isDown = true;
  await page.route(/\/api\/v1\/conversations\/[0-9a-f-]{36}\/messages$/u, async (route) => {
    if (!isDown || route.request().method() !== "POST") return route.fallback();
    return route.abort("internetdisconnected");
  });
  await send(page, `${tag}-second`);
  await expect(page.getByText("Sage could not send your message. Try again.")).toBeVisible();
  await expect(page.getByText("Your message is saved")).toHaveCount(0);
  isDown = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(messages.getByText(`Simulated reply to: ${tag}-second`)).toBeVisible();
  // Sent once, not answered twice: two messages and two replies, the first reply kept.
  await expect(messages.locator(":scope > li")).toHaveCount(4);
  await expect(messages.getByText(`Simulated reply to: ${tag}-first`)).toHaveCount(1);
  await page.reload();
  await expect(messages.getByText(`Simulated reply to: ${tag}-second`)).toBeVisible();
  await expect(messages.locator(":scope > li")).toHaveCount(4);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test("a chat that fails to load says so with its reference and loads on Retry", async ({
  page,
}) => {
  const tag = `loadfail-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChat(page);
  await send(page, tag);
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages.getByText(`Simulated reply to: ${tag}`)).toBeVisible();
  let isDown = true;
  await page.route(/\/api\/v1\/conversations\/[0-9a-f-]{36}$/u, async (route) => {
    if (!isDown || route.request().method() !== "GET") return route.fallback();
    return route.fulfill({
      status: 503,
      headers: { "content-type": "application/json", "x-request-id": "req_e2e_chat_load" },
      body: JSON.stringify({
        error: { code: "unavailable", message: "x", requestId: "req_e2e_chat_load", details: {} },
      }),
    });
  });
  await page.reload();
  await expect(page.getByText("Could not load this chat.")).toBeVisible();
  await expect(page.getByText("req_e2e_chat_load")).toBeVisible();
  await expect(page.getByText("Conversation not found")).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  isDown = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(messages.getByText(`Simulated reply to: ${tag}`)).toBeVisible();
});

test("Enter sends on a desktop and adds a line on a touch screen (design 06 section 4)", async ({
  page,
  isMobile,
}) => {
  const tag = `enter-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await startChat(page);
  const composer = page.getByLabel("Message", { exact: true });
  await composer.fill(tag);
  await composer.press("Enter");
  const messages = page.getByRole("list", { name: "Messages" });
  if (isMobile) {
    await expect(composer).toHaveValue(`${tag}\n`);
    await expect(messages.getByText(tag)).toHaveCount(0);
    await composer.pressSequentially("second line");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(messages.getByText(`Simulated reply to: ${tag}`)).toBeVisible();
  } else {
    await expect(messages.getByText(`Simulated reply to: ${tag}`)).toBeVisible();
    await expect(composer).toHaveValue("");
  }
});
