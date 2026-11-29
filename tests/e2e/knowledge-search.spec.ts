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

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

const tag = () => `${Date.now()}${Math.random().toString(36).slice(2, 7)}`;

async function uploadNote(page: Page, input: { title: string; body: string }) {
  const { title, body } = input;
  const response = await page.request.post("/api/v1/knowledge/documents", {
    headers: { origin: BASE },
    multipart: {
      file: {
        name: "note.md",
        mimeType: "text/markdown",
        buffer: Buffer.from(`# ${title}\n\n${body}`),
      },
    },
  });
  expect(response.status()).toBe(201);
}

for (const scheme of ["light", "dark"] as const) {
  test(`search finds a passage and opens the document at it (${scheme})`, async ({ page }) => {
    const word = `zephyr${tag()}`;
    const title = `Garden notes ${tag()}`;
    const filler = Array.from({ length: 30 }, (_, index) => `Line ${index} about soil and seeds.`);
    await signIn(page);
    await page.emulateMedia({ colorScheme: scheme });
    await uploadNote(page, {
      title,
      body: `${filler.join("\n\n")}\n\n## Watering\n\nThe ${word} valve opens at six.`,
    });
    await page.goto("/knowledge");
    const search = page.getByRole("searchbox", { name: "Search knowledge" });
    await search.fill(word);
    await search.press("Enter");
    const results = page.getByRole("region", { name: "Search results" });
    const result = results.getByRole("link").filter({ hasText: title });
    await expect(result).toContainText("Watering");
    await expect(result.locator("mark")).toHaveText(word);
    await expectAccessible(page);

    await result.click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const passage = page.locator("section[data-cited]");
    await expect(passage).toContainText(`The ${word} valve opens at six.`);
    await expect(passage).toBeInViewport();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Details" }).click();
    const details = page.getByRole("dialog", { name: "Details" });
    await expect(details.getByText("note.md")).toBeVisible();
    await expectAccessible(page);
  });
}

test("search says when the knowledge base has no answer, and clearing shows the list", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/knowledge");
  const search = page.getByRole("searchbox", { name: "Search knowledge" });
  const missing = `quasar${tag()}`;
  await search.fill(missing);
  await search.press("Enter");
  await expect(page.getByRole("status")).toContainText(`don’t contain anything about “${missing}”`);
  await search.fill("");
  await expect(page.getByRole("region", { name: "Search results" })).toHaveCount(0);
});

test("a document can be deleted from its page", async ({ page }) => {
  const title = `Old memo ${tag()}`;
  await signIn(page);
  await uploadNote(page, { title, body: "Nothing important." });
  await page.goto("/knowledge");
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(page).toHaveURL(/\/knowledge$/);
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
});

test("a document is summarized, re-indexed and its original downloaded from its page", async ({
  page,
}) => {
  const title = `Field log ${tag()}`;
  await signIn(page);
  await uploadNote(page, { title, body: "Rain on Monday." });
  await page.goto("/knowledge");
  await page.getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "Re-index" }).click();
  await expect(page.getByText("Search index rebuilt")).toBeVisible();
  await page.getByRole("button", { name: "Summarize" }).click();
  const summary = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Summary", exact: true }) });
  await expect(summary).toContainText("Rain on Monday.");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download original" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("note.md");
  await expectAccessible(page);
});

test("a collection is created, receives uploads and filters the list and search", async ({
  page,
}) => {
  const name = `Orchard ${tag()}`;
  const word = `nimbus${tag()}`;
  const outside = `Loose note ${tag()}`;
  await signIn(page);
  await uploadNote(page, { title: outside, body: `The ${word} is outside.` });
  await page.goto("/knowledge");
  const collectionsNav = page.getByRole("navigation", { name: "Collections" });
  await collectionsNav.getByRole("button", { name: "New collection" }).click();
  const dialog = page.getByRole("dialog", { name: "New collection" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Create collection" }).click();
  const chosen = collectionsNav.getByRole("button", { name: `${name} (0)` });
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("No documents yet")).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("button", { name: "Upload" }).first().click();
  const upload = page.getByRole("dialog", { name: "Upload documents" });
  await expect(upload).toContainText(`They go into ${name}.`);
  await upload.getByLabel("Files to upload").setInputFiles({
    name: "inside.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(`# Inside ${word}\n\nThe ${word} is inside.`),
  });
  await expect(upload.getByText("Added")).toBeVisible();
  await upload.getByRole("button", { name: "Done" }).click();
  const documents = page.getByRole("list", { name: "Documents" });
  await expect(documents.getByRole("listitem")).toHaveCount(1);
  await expect(collectionsNav.getByRole("button", { name: `${name} (1)` })).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Search knowledge" });
  await search.fill(word);
  await search.press("Enter");
  const results = page.getByRole("region", { name: "Search results" });
  await expect(results.getByRole("link")).toHaveCount(1);
  await collectionsNav.getByRole("button", { name: "All documents" }).click();
  await expect(results.getByRole("link")).toHaveCount(2);
});

for (const scheme of ["light", "dark"] as const) {
  test(`a chat answer cites the passage and the citation opens it (${scheme})`, async ({
    page,
    isMobile,
  }) => {
    const word = `quillon${tag()}`;
    const title = `Orchard notes ${tag()}`;
    const filler = Array.from({ length: 30 }, (_, index) => `Line ${index} about bark and roots.`);
    await signIn(page);
    await page.emulateMedia({ colorScheme: scheme });
    await uploadNote(page, {
      title,
      body: `${filler.join("\n\n")}\n\n## Pump\n\nThe ${word} pump runs every Tuesday at dawn.`,
    });
    await page.goto("/chat");
    await page.getByRole("button", { name: "New chat" }).first().click();
    await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
    await page.getByLabel("Message", { exact: true }).fill(`When does the ${word} pump run?`);
    await page.getByRole("button", { name: "Send" }).click();

    const messages = page.getByRole("list", { name: "Messages" });
    await expect(messages.getByText("From your documents:")).toBeVisible();
    const marker = messages.getByRole("link", { name: "Source 1" });
    await expect(marker).toBeVisible();
    await expect(messages.getByText("[S1]")).toHaveCount(0);
    const chip = messages.getByRole("link", { name: new RegExp(`Document: ${title}`) });
    await expect(chip).toBeVisible();
    await expect(messages).toContainText(`The ${word} pump runs every Tuesday at dawn.`);
    if (isMobile) {
      // Design 06: touch targets are at least 44 px tall on touch devices.
      for (const target of [chip, page.getByRole("button", { name: "Send" })]) {
        expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
    }
    await expectAccessible(page);

    // Citations survive a reload, then the chip opens the cited passage.
    await page.reload();
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const passage = page.locator("section[data-cited]");
    await expect(passage).toContainText(`The ${word} pump runs every Tuesday at dawn.`);
    await expect(passage).toBeInViewport();
  });
}

test("ask about this starts a chat that answers from that document only", async ({ page }) => {
  const word = `tamarind${tag()}`;
  const title = `Kiln log ${tag()}`;
  const other = `Kiln rumours ${tag()}`;
  await signIn(page);
  await uploadNote(page, { title, body: `The ${word} kiln fires on Mondays.` });
  await uploadNote(page, {
    title: other,
    body: `The ${word} kiln fires on Fridays, says a rumour.`,
  });
  await page.goto("/knowledge");
  await page.getByRole("list", { name: "Documents" }).getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "Ask about this" }).click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Answers only from")).toBeVisible();
  await expect(page.getByRole("heading", { name: `Ask about ${title}` })).toBeVisible();
  await expectAccessible(page);

  await page.getByLabel("Message", { exact: true }).fill(`When does the ${word} kiln fire?`);
  await page.getByRole("button", { name: "Send" }).click();
  const messages = page.getByRole("list", { name: "Messages" });
  await expect(messages).toContainText("fires on Mondays");
  const sources = messages.getByRole("list", { name: "Sources" });
  await expect(sources.getByRole("link", { name: new RegExp(title) })).toBeVisible();
  await expect(sources.getByRole("link", { name: new RegExp(other) })).toHaveCount(0);
});

test("a document moves into a collection from its page", async ({ page }) => {
  const title = `Shelf note ${tag()}`;
  const shelf = `Shelf ${tag()}`;
  await signIn(page);
  const created = await page.request.post("/api/v1/knowledge/collections", {
    headers: { origin: BASE },
    data: { name: shelf },
  });
  expect(created.status()).toBe(201);
  await uploadNote(page, { title, body: "Short note about shelves." });
  await page.goto("/knowledge");
  await page.getByRole("list", { name: "Documents" }).getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Move to collection" });
  await expect(dialog.getByRole("radio", { name: "No collection" })).toBeChecked();
  await dialog.getByRole("radio", { name: shelf }).check();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("Moved", { exact: true })).toBeVisible();
  await expect(dialog).toBeHidden();

  await page.goto("/knowledge");
  const collections = page.getByRole("navigation", { name: "Collections" });
  await collections.getByRole("button", { name: new RegExp(shelf) }).click();
  await expect(
    page.getByRole("list", { name: "Documents" }).getByRole("link", { name: title }),
  ).toBeVisible();
});

test("the document outline sits beside the text on wide screens and in a sheet on small ones", async ({
  page,
  isMobile,
}) => {
  const title = `Outline guide ${tag()}`;
  const filler = Array.from({ length: 40 }, (_, index) => `Line ${index} about the season.`);
  await signIn(page);
  await uploadNote(page, {
    title,
    body: `## Planting\n\n${filler.join("\n\n")}\n\n## Harvest\n\nPick the beans in August.`,
  });
  await page.goto("/knowledge");
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const harvest = page.getByText("Pick the beans in August.");
  if (isMobile) {
    await page.getByRole("button", { name: "Outline" }).click();
    const sheet = page.getByRole("dialog", { name: "On this page" });
    await expect(sheet.getByRole("link", { name: "Planting" })).toBeVisible();
    await expectAccessible(page);
    await sheet.getByRole("link", { name: "Harvest" }).click();
    await expect(sheet).toBeHidden();
  } else {
    await expect(page.getByRole("button", { name: "Outline" })).toBeHidden();
    const outline = page.getByRole("navigation", { name: "Outline" });
    await outline.getByRole("link", { name: "Harvest" }).click();
  }
  await expect(page).toHaveURL(/#passage-/);
  await expect(harvest).toBeInViewport();
});
