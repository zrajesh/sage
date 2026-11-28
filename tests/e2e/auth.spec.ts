import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

for (const colorScheme of ["light", "dark"] as const) {
  test(`sign-in page is accessible and complete in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/sign-in");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Continue with GitHub" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  });
}

test("refusal is shown without detail", async ({ page }) => {
  await page.goto("/sign-in?error=refused");
  await expect(page.getByText("This account cannot sign in to this Sage.")).toBeVisible();
  await expect(page.locator("main [role=alert]")).toHaveText(
    "This account cannot sign in to this Sage.",
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test("the owner signs in through the simulated provider and can sign out", async ({
  page,
  request,
}) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Continue with GitHub" }).click();
  await expect(page).toHaveURL(`${BASE}/`);
  const cookies = await page.context().cookies();
  const session = cookies.find(({ name }) => name === "sage_session");
  const { httpOnly, sameSite } = session ?? {};
  expect(httpOnly).toBe(true);
  expect(sameSite).toBe("Lax");
  const status = await page.request.get("/api/v1/auth/session");
  expect(status.status()).toBe(200);
  const logout = await page.request.post("/api/v1/auth/logout", { headers: { origin: BASE } });
  expect(logout.status()).toBe(200);
  expect((await page.request.get("/api/v1/auth/session")).status()).toBe(401);
  // Without any cookie the API refuses, and a foreign origin cannot post.
  expect((await request.get("/api/v1/auth/session")).status()).toBe(401);
  const foreign = await request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: "https://evil.example" },
  });
  expect(foreign.status()).toBe(403);
});

test("a callback without the state cookie is refused", async ({ page }) => {
  await page.goto("/api/v1/auth/github/callback?code=code-sim-owner&state=forged");
  await expect(page).toHaveURL(/\/sign-in\?error=refused/);
});
