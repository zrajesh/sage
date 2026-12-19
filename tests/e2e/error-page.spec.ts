import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/*
 * The redirect itself (a page whose database cannot be reached lands here with a logged
 * reference) was checked live against a server pointed at a closed port; see task 9.4. The
 * database-down mapping is covered in tests/integration/failure-injection.test.ts.
 */

const REFERENCE = "0190a000-0000-7000-8000-0000000e0001";

test("the error page shows the reference and returns to the page that failed", async ({ page }) => {
  await page.goto(`/error?ref=${REFERENCE}&from=${encodeURIComponent("/chat?x=1")}`);
  await expect(
    page.getByRole("heading", { name: "Something went wrong on our side." }),
  ).toBeVisible();
  await expect(page.getByText(REFERENCE)).toBeVisible();
  await expect(page.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/chat?x=1");
  await expect(page.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test("the error page never sends the owner to another site or shows a forged reference", async ({
  page,
}) => {
  await page.goto(
    `/error?ref=${encodeURIComponent("<b>x</b>")}&from=${encodeURIComponent("//evil.example")}`,
  );
  await expect(page.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/");
  await expect(page.getByText("Reference")).toHaveCount(0);
});
