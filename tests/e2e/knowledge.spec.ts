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
