import { expect, test } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

test("visitors without a session are sent to sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
});
