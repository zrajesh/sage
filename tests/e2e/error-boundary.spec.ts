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

for (const colorScheme of ["light", "dark"] as const) {
  test(`a screen failing in the browser keeps the shell and recovers on Try again (${colorScheme})`, async ({
    page,
  }) => {
    await signIn(page);
    await page.emulateMedia({ colorScheme });
    await page.goto("/dev/error-probe");
    await page.getByRole("button", { name: "Fail now" }).click();
    const heading = page.getByRole("heading", { name: "Something went wrong on our side." });
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
    // The thrown message can hold private details; it never reaches the screen.
    await expect(page.getByText("Probe failure with private detail")).toHaveCount(0);
    // The fallback sits inside the app shell, so navigation stays available.
    await expect(page.getByRole("navigation").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Probe ready")).toBeVisible();
    await expect(heading).toHaveCount(0);
  });
}

test("the error probe is not a page without test sign-in being enabled for the owner", async ({
  request,
}) => {
  // Signed out, the app layout sends the visitor to sign-in before the probe can render.
  const response = await request.get("/dev/error-probe", { maxRedirects: 0 });
  expect([302, 303, 307, 308, 404]).toContain(response.status());
});
