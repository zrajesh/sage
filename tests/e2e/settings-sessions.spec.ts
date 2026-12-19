import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import * as z from "zod/mini";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

test("revoking another session lists it, then signs that device out", async ({
  page,
  browser,
  isMobile,
}) => {
  // The other device is found by its name; one project at a time keeps that name unique.
  test.skip(isMobile, "the real revoke runs once, on desktop");
  const other = await browser.newContext({ baseURL: BASE, userAgent: FIREFOX_LINUX });
  try {
    const signedIn = await other.request.post("/api/v1/auth/test-sign-in", {
      headers: { origin: BASE },
    });
    expect(signedIn.status()).toBe(200);
    await signIn(page);
    await page.goto("/settings");
    const list = page.getByRole("list", { name: "Active sessions" });
    await expect(list.getByText("This device")).toBeVisible();
    const revoke = list.getByRole("button", { name: /^Revoke Firefox on Linux/u });
    await expect(revoke).toHaveCount(1);
    await revoke.click();
    await expect(page.getByText("Session revoked")).toBeVisible();
    await expect(list.getByRole("button", { name: /^Revoke Firefox on Linux/u })).toHaveCount(0);
    expect((await other.request.get("/api/v1/auth/session")).status()).toBe(401);
    expect((await page.request.get("/api/v1/auth/session")).status()).toBe(200);
  } finally {
    await other.close();
  }
});

test("the current session cannot be revoked from the list", async ({ page }) => {
  await signIn(page);
  const listed = await page.request.get("/api/v1/settings/sessions");
  const { items } = z
    .object({ items: z.array(z.object({ id: z.string(), isCurrent: z.boolean() })) })
    .parse(await listed.json());
  const current = items.find(({ isCurrent }) => isCurrent);
  expect(current).toBeDefined();
  const refused = await page.request.delete(`/api/v1/settings/sessions/${current?.id ?? ""}`, {
    headers: { origin: BASE },
  });
  expect(refused.status()).toBe(409);
});

test("Sign out other sessions says how many were signed out", async ({ page }) => {
  // Signing in twice leaves the first session as another one to sign out.
  await signIn(page);
  await signIn(page);
  // Other tests share the one test owner, so the sign-out itself is answered here.
  await page.route("**/api/v1/settings/sessions/revoke-others", async (route) => {
    await route.fulfill({ status: 200, json: { revoked: 2 } });
  });
  await page.goto("/settings");
  await expect(page.getByRole("list", { name: "Active sessions" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out other sessions" }).click();
  await expect(page.getByText("Signed out 2 sessions")).toBeVisible();
});

test("sessions has no accessibility violations", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByRole("list", { name: "Active sessions" })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
