import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function expectCleanPage(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
}

async function documentTitles(page: Page): Promise<string> {
  return await (await page.request.get("/api/v1/knowledge/documents")).text();
}

async function taskTitles(page: Page): Promise<string> {
  return await (await page.request.get("/api/v1/tasks?view=inbox")).text();
}

const unique = (label: string, project: string) => `${label} ${project} ${Date.now()}`;

test("quick capture saves a note to Knowledge and a task to the inbox", async ({
  page,
}, testInfo) => {
  await signIn(page);
  await page.goto("/capture");
  await page.waitForLoadState("networkidle");
  const note = unique("Synthetic captured note", testInfo.project.name);
  await page.getByRole("textbox", { name: "Capture" }).fill(note);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Note saved")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Capture" })).toHaveValue("");
  await expect.poll(() => documentTitles(page)).toContain(note);

  const task = unique("Synthetic captured task", testInfo.project.name);
  await page.getByRole("textbox", { name: "Capture" }).fill(`${task}\nwith a second line`);
  await page.getByRole("radio", { name: "Task" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Task saved")).toBeVisible();
  await expect.poll(() => taskTitles(page)).toContain(task);
  await expectCleanPage(page);
});

test("a share from another app fills the capture field", async ({ page }) => {
  await signIn(page);
  const query = new URLSearchParams({
    title: "Shared article",
    text: "Worth reading later",
    url: "https://example.test/article",
  });
  await page.goto(`/capture?${query.toString()}`);
  await expect(page.getByRole("textbox", { name: "Message from another app" })).toHaveValue(
    "Shared article\nWorth reading later\nhttps://example.test/article",
  );
  // The shared text leaves the address at once, so it is not kept in the browser history.
  await expect(page).toHaveURL(`${BASE}/capture`);
  const manifest: unknown = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({
    share_target: { action: "/capture", method: "get", params: { text: "text", url: "url" } },
  });
});

test("a shared message is summarized and a reply is drafted to copy, never sent", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);
  const message = "Asha: Are we still on for dinner on Friday at the synthetic cafe?";
  await page.goto(`/capture?${new URLSearchParams({ text: message }).toString()}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("textbox", { name: "Message from another app" })).toHaveValue(
    message,
  );

  await page.getByRole("button", { name: "Summarize" }).click();
  const summary = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Summary", exact: true }) });
  await expect(summary).toContainText("dinner on Friday");

  await page.getByRole("button", { name: "Draft a reply" }).click();
  const reply = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Drafted reply", exact: true }) });
  await expect(reply).toContainText("Sage can't send this for you.");
  await expect(summary).toHaveCount(0);
  await reply.getByRole("button", { name: "Copy reply" }).click();
  await expect(page.getByText("Reply copied")).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("dinner on Friday");
  await expectCleanPage(page);

  // Editing the message drops the answer about the old text.
  await page.getByRole("textbox", { name: "Message from another app" }).fill("Something else");
  await expect(reply).toHaveCount(0);
});

test("the assist route refuses another origin and empty messages", async ({ page }) => {
  await signIn(page);
  const crossSite = await page.request.post("/api/v1/messages/assist", {
    headers: { origin: "https://evil.example" },
    data: { action: "summarize", text: "hello" },
  });
  expect(crossSite.status()).toBe(403);
  const empty = await page.request.post("/api/v1/messages/assist", {
    headers: { origin: BASE },
    data: { action: "reply", text: "   " },
  });
  expect(empty.status()).toBe(400);
});

test("offline captures wait on this device and sync when back online", async ({
  page,
  context,
}, testInfo) => {
  await signIn(page);
  await page.goto("/capture");
  await page.waitForLoadState("networkidle");
  const note = unique("Synthetic offline note", testInfo.project.name);
  await context.setOffline(true);
  await page.getByRole("textbox", { name: "Capture" }).fill(note);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved on this device")).toBeVisible();
  const waiting = page.getByRole("list", { name: "Captures on this device" });
  await expect(waiting.getByText(note)).toBeVisible();
  await expect(waiting.getByText("Will sync when online")).toBeVisible();
  await expectCleanPage(page);
  await context.setOffline(false);
  await expect(waiting).toHaveCount(0);
  await expect.poll(() => documentTitles(page)).toContain(note);
});

const queueOf = (raw: string) => z.array(z.record(z.string(), z.unknown())).parse(JSON.parse(raw));

async function storeQueue(page: Page, value: string): Promise<void> {
  await page.evaluate((raw) => {
    window.localStorage.setItem("sage-capture-queue", raw);
  }, value);
}

/** Saves a capture while offline and returns the queue as stored, to change it for a test. */
async function keepOffline(page: Page, context: BrowserContext, text: string): Promise<string> {
  await page.goto("/capture");
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.getByRole("textbox", { name: "Capture" }).fill(text);
  await page.getByRole("radio", { name: "Task" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved on this device")).toBeVisible();
  return await page.evaluate(() => window.localStorage.getItem("sage-capture-queue") ?? "[]");
}

test("a capture the server refuses stays with the reason until discarded", async ({
  page,
  context,
}) => {
  await signIn(page);
  const stored = await keepOffline(page, context, "Synthetic refused task");
  const refused = queueOf(stored).map((item) => ({
    ...item,
    failure: "That project does not exist.",
  }));
  await storeQueue(page, JSON.stringify(refused));
  await context.setOffline(false);
  await page.goto("/capture");
  const waiting = page.getByRole("list", { name: "Captures on this device" });
  await expect(waiting.getByText("That project does not exist.")).toBeVisible();
  await expect(waiting.getByText("Not saved")).toBeVisible();
  await waiting.getByRole("button", { name: "Discard" }).click();
  await expect(waiting).toHaveCount(0);
});

test("a capture another account kept on this device is neither shown nor sent", async ({
  page,
  context,
}) => {
  await signIn(page);
  const stored = await keepOffline(page, context, "Synthetic other account task");
  // The same capture, but written by someone else signed in on this device before.
  const foreign = JSON.stringify(
    queueOf(stored).map((item) => ({ ...item, ownerId: crypto.randomUUID() })),
  );
  await storeQueue(page, foreign);
  await context.setOffline(false);
  await page.goto("/capture");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("list", { name: "Captures on this device" })).toHaveCount(0);
  const kept = await page.evaluate(() => window.localStorage.getItem("sage-capture-queue"));
  expect(kept).toBe(foreign);
});

test("Ask Sage opens a new chat with the text in the composer, not sent", async ({ page }) => {
  await signIn(page);
  await page.goto("/capture");
  await page.waitForLoadState("networkidle");
  await page.getByRole("textbox", { name: "Capture" }).fill("Synthetic question to ask later");
  await page.getByRole("radio", { name: "Ask Sage" }).click();
  await expect(page.getByLabel("Project")).toHaveCount(0);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(page.getByLabel("Message")).toHaveValue("Synthetic question to ask later");
});

test("the phone bottom bar opens the full-screen capture page", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the bottom bar is a phone layout");
  await signIn(page);
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Capture" }).click();
  await expect(page).toHaveURL(`${BASE}/capture`);
  await expect(page.getByRole("heading", { name: "Quick capture", level: 1 })).toBeVisible();
});
