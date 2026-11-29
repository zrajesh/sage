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

test("a chat reply shows up as a completed run in the activity list", async ({ page }) => {
  await signIn(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await page.getByLabel("Message", { exact: true }).fill("activity probe");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("list", { name: "Messages" }).getByText("Simulated reply to: activity probe"),
  ).toBeVisible();

  await page.goto("/activity");
  await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
  await expect(page.getByText("Chat reply").first()).toBeVisible();
  await expect(page.getByText("Completed").first()).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await page.getByRole("tab", { name: "Errors" }).click();
  await expect(page.getByRole("tab", { name: "Errors", selected: true })).toBeVisible();
  await expect(page.getByText("Completed")).toHaveCount(0);
});

test("activity needs a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/activity")).status()).toBe(401);
});
