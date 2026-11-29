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

test("a memory can be added, is listed as stated by the owner, and can be deleted", async ({
  page,
}) => {
  const fact = `I prefer short answers ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await signIn(page);
  await page.goto("/memory");
  await page.getByLabel("Add a memory").fill(fact);
  await page.getByRole("button", { name: "Add memory" }).click();
  const list = page.getByRole("list", { name: "Memories" });
  const row = list.getByRole("listitem").filter({ hasText: fact });
  await expect(row).toBeVisible();
  await expect(row.getByText("You said this")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await row.getByRole("button", { name: /Delete memory/ }).click();
  await page.getByRole("button", { name: "Delete memory", exact: true }).click();
  await expect(row).toHaveCount(0);
});

test("memories need a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/memories")).status()).toBe(401);
});
