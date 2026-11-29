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

test("a document is re-indexed and its original downloaded from its page", async ({ page }) => {
  const title = `Field log ${tag()}`;
  await signIn(page);
  await uploadNote(page, { title, body: "Rain on Monday." });
  await page.goto("/knowledge");
  await page.getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "Re-index" }).click();
  await expect(page.getByText("Search index rebuilt")).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download original" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("note.md");
  await expectAccessible(page);
});
