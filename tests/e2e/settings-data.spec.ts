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
  // The card shows its own notice, so the shell's dialog stays closed.
  await expect(page.getByRole("dialog", { name: "Sign in again" })).toHaveCount(0);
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

// Every spec signs in as the same synthetic owner, so real deletion would remove other specs' data
// mid-run. These journeys stub the delete replies; integration tests cover the deletion itself.
test("deleting a category asks first, then says it is done", async ({ page }) => {
  await signIn(page);
  let calls = 0;
  await page.route("**/api/v1/data/categories/conversations", (route) => {
    calls += 1;
    return route.fulfill({ status: 200, json: { deleted: 3 } });
  });
  await page.goto("/settings#data");
  await page.getByRole("button", { name: "Delete all conversations" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete all conversations?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(calls).toBe(0);
  await page.getByRole("button", { name: "Delete all conversations" }).click();
  await dialog.getByRole("button", { name: "Delete conversations" }).click();
  await expect(page.getByText("Conversations deleted")).toBeVisible();
  expect(calls).toBe(1);
});

test("deleting the account needs the typed phrase, then signs out", async ({ page }) => {
  await signIn(page);
  let body: unknown;
  await page.route("**/api/v1/data/delete-account", (route) => {
    body = route.request().postDataJSON();
    return route.fulfill({ status: 204 });
  });
  await page.goto("/settings#data");
  const button = page.getByRole("button", { name: "Delete account" });
  await expect(button).toBeDisabled();
  await page.getByLabel('Type "delete my account" to confirm').fill("delete my account");
  await expect(button).toBeEnabled();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await button.click();
  await page.waitForURL(`${BASE}/sign-in`);
  expect(body).toEqual({ confirm: "delete my account" });
});

test("the server refuses deletion without the phrase, from another origin, or for no category", async ({
  page,
}) => {
  await signIn(page);
  const post = (data: unknown, origin = BASE) =>
    page.request.post("/api/v1/data/delete-account", { headers: { origin }, data });
  expect((await post({ confirm: "delete" })).status()).toBe(400);
  expect((await post({ confirm: "delete my account" }, "https://evil.example")).status()).toBe(403);
  const unknown = await page.request.delete("/api/v1/data/categories/everything", {
    headers: { origin: BASE },
  });
  expect(unknown.status()).toBe(404);
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(200);
});
