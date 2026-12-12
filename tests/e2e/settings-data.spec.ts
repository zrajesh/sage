import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readZip } from "../helpers/read-zip";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

test("Export data downloads a ZIP archive with a manifest and the owner's records", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/settings#data");
  await expect(page.getByRole("heading", { name: "Data", exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export data" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^sage-export-\d{4}-\d{2}-\d{2}\.zip$/u);
  await expect(page.getByText("Export downloaded")).toBeVisible();
  const entries = readZip(new Uint8Array(await readFile(await file.path())));
  const manifest: unknown = JSON.parse(new TextDecoder().decode(entries.get("manifest.json")));
  expect(manifest).toMatchObject({ format: "sage-export", version: 1 });
  expect(entries.has("data/sessions.json")).toBe(true);
  expect(new TextDecoder().decode(entries.get("data/sessions.json"))).not.toContain("token_hash");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test("an old sign-in is asked to sign in again and comes back to Data", async ({ page }) => {
  await signIn(page);
  // The server refuses sign-ins older than 15 minutes; the reply is stubbed to show the journey.
  await page.route("**/api/v1/data/export", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "reauth_required", message: "Sign in again.", requestId: "r", details: {} },
      }),
    }),
  );
  await page.goto("/settings#data");
  await page.getByRole("button", { name: "Export data" }).click();
  const notice = page.getByRole("status").filter({ hasText: "sign in again before you export" });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Sign in again" }).click();
  await page.waitForURL(`${BASE}/settings#data`);
  await expect(page.getByRole("heading", { name: "Data", exact: true })).toBeVisible();
});

test("export refuses a request from another origin", async ({ page }) => {
  await signIn(page);
  const response = await page.request.post("/api/v1/data/export", {
    headers: { origin: "https://evil.example" },
  });
  expect(response.status()).toBe(403);
});
