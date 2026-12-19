import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { TEST_DATABASE_URL } from "../helpers/test-db";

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

const tag = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

test("a file is uploaded, shown as ready, skipped when uploaded again, and deleted", async ({
  page,
}) => {
  const title = `Synthetic plan ${tag()}`;
  const file = {
    name: "plan.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(`# ${title}\n\nShip on Thursday.`),
  };
  await signIn(page);
  await page.goto("/knowledge");
  await page.getByRole("button", { name: "Upload" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Upload documents" });
  await dialog.getByLabel("Files to upload").setInputFiles(file);
  const uploads = dialog.getByRole("list", { name: "Uploads" });
  await expect(uploads.getByText("Added")).toBeVisible();
  await expectAccessible(page);
  await dialog.getByLabel("Files to upload").setInputFiles(file);
  await expect(uploads.getByText("Already in your knowledge base")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();

  const row = page
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ hasText: title });
  await expect(row).toHaveCount(1);
  await expect(row.getByText("Ready")).toBeVisible();
  await expect(row.getByText("Markdown")).toBeVisible();
  await expectAccessible(page);
  await row.getByRole("button", { name: `Delete ${title}` }).click();
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(row).toHaveCount(0);
});

test("a chat export is labelled sensitive, listed, searchable and opened", async ({ page }) => {
  const word = `kayak${Date.now().toString(36)}`;
  const name = `WhatsApp Chat ${tag()}.txt`;
  const title = name.replace(/\.txt$/, "");
  await signIn(page);
  await page.goto("/knowledge");
  await page.getByRole("button", { name: "Upload" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Upload documents" });
  await expect(dialog.getByText("Sensitive", { exact: true })).toBeVisible();
  await dialog.getByLabel("Files to upload").setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(
      `03/02/2024, 18:01 - Sam Doe: The ${word} trip moves to Saturday\n` +
        "03/02/2024, 18:02 - Alex Roe: Fine, I will bring the paddles\n",
    ),
  });
  await expect(dialog.getByText("Added as a sensitive chat export")).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Done" }).click();

  const row = page
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ hasText: title });
  await expect(row.getByText("Sensitive", { exact: true })).toBeVisible();
  await expect(row.getByText("Chat export")).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Search knowledge" });
  await search.fill(word);
  await search.press("Enter");
  const result = page
    .getByRole("region", { name: "Search results" })
    .getByRole("link")
    .filter({ hasText: title });
  await result.click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByText("Sensitive", { exact: true })).toBeVisible();
  await expect(page.getByText(`The ${word} trip moves to Saturday`)).toBeVisible();
  await expectAccessible(page);
});

test("an unsupported file is listed with its reason", async ({ page }) => {
  await signIn(page);
  await page.goto("/knowledge");
  await page.getByRole("button", { name: "Upload" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Upload documents" });
  await dialog.getByLabel("Files to upload").setInputFiles({
    name: `fake-${tag()}.pdf`,
    mimeType: "application/pdf",
    buffer: Buffer.from(`not a pdf ${tag()}`),
  });
  await expect(dialog.getByRole("alert")).toContainText("supported");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Unsupported").first()).toBeVisible();
});

test("a web page is added, and a private address is refused with a reason", async ({ page }) => {
  await signIn(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/knowledge");
  await page.getByRole("button", { name: "Add URL" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a web page" });
  await dialog.getByLabel("Web address").fill("https://internal.example/admin");
  await dialog.getByRole("button", { name: "Add page" }).click();
  await expect(dialog.getByText("private network")).toBeVisible();
  await expectAccessible(page);
  await dialog.getByLabel("Web address").fill("https://docs.example/handbook");
  await dialog.getByRole("button", { name: "Add page" }).click();
  await expect(dialog).toBeHidden();
  const row = page
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ hasText: "Team handbook" });
  await expect(row.first()).toBeVisible();
  await expect(row.first().getByText("Web page")).toBeVisible();
  await expectAccessible(page);
});

test("knowledge needs a signed-in owner and checks the origin of writes", async ({
  page,
  request,
}) => {
  expect((await request.get("/api/v1/knowledge/documents")).status()).toBe(401);
  await signIn(page);
  const forged = await page.request.post("/api/v1/knowledge/documents/url", {
    headers: { origin: "https://evil.example" },
    data: { url: "https://docs.example/handbook" },
  });
  expect(forged.status()).toBe(403);
});

test("a real PDF is read in the isolated parser and becomes ready", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "uploads share one rate limit; desktop is enough");
  // This extra upload must not use up the shared upload limit the other upload tests rely on.
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  await pool.query("delete from rate_limit_buckets").finally(() => pool.end());
  const { syntheticPdf } = await import("../../src/server/modules/knowledge/pdf-fixture");
  const word = `Kestrel${tag().replace(/\W/g, "")}`;
  await signIn(page);
  await page.goto("/knowledge");
  await page.getByRole("button", { name: "Upload" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Upload documents" });
  const fileName = `brief-${tag()}.pdf`;
  await dialog.getByLabel("Files to upload").setInputFiles({
    name: fileName,
    mimeType: "application/pdf",
    buffer: Buffer.from(syntheticPdf([`Page one mentions ${word}.`, "Page two."])),
  });
  await expect(dialog.getByRole("list", { name: "Uploads" }).getByText("Added")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  const row = page
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ hasText: fileName.replace(/\.pdf$/, "") });
  await expect(row.getByText("Ready")).toBeVisible();
});

test("the upload dialog stays open while files upload and says when files were left out", async ({
  page,
}) => {
  await signIn(page);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Answer uploads from the test so the dialog can be checked mid-upload without real ingestion.
  await page.route(/\/api\/v1\/knowledge\/documents$/, async (route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }
    await held;
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "invalid_input", message: "Held by the test.", requestId: "r", details: {} },
      }),
    });
  });
  await page.goto("/knowledge");
  await page.getByRole("button", { name: "Upload" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Upload documents" });
  const files = Array.from({ length: 12 }, (_, index) => ({
    name: `note-${index}.txt`,
    mimeType: "text/plain",
    buffer: Buffer.from(`note ${index}`),
  }));
  await dialog.getByLabel("Files to upload").setInputFiles(files);
  await expect(dialog.getByRole("status")).toContainText("2 files were left out");
  await expect(dialog.getByRole("list", { name: "Uploads" }).getByRole("listitem")).toHaveCount(10);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Done" })).toBeDisabled();
  release();
  await expect(dialog.getByText("Held by the test.")).toHaveCount(10);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
});

test("the document list and collections arrive with the page", async ({ page }) => {
  const name = `Server first ${tag()}`;
  await signIn(page);
  const created = await page.request.post("/api/v1/knowledge/collections", {
    headers: { origin: BASE },
    data: { name },
  });
  expect(created.ok()).toBe(true);
  const reads: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/v1/knowledge/")) reads.push(pathname);
  });
  const response = await page.goto("/knowledge");
  // In the server's HTML, before any script runs (architecture 05, section 4).
  expect(await response?.text()).toContain(name);
  await expect(page.getByRole("heading", { name: "Knowledge", level: 1 })).toBeVisible();
  await expect(page.getByText(name).first()).toBeVisible();
  expect(reads).toEqual([]);
  await expectAccessible(page);
});
