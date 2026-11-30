import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { seedApproval } from "../helpers/seed-approval";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

test("the Approvals tab opens the run, which hides the target until Show and can be cancelled", async ({
  page,
}) => {
  await signIn(page);
  const unique = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const toolId = `probe.${unique}`;
  const target = `synthetic-${unique}@example.test`;
  const runId = await seedApproval({ target, toolId });

  await page.goto("/activity");
  await page.getByRole("tab", { name: "Approvals" }).click();
  const row = page.getByRole("listitem").filter({ hasText: toolId });
  await expect(row).toContainText("Waiting");
  await expect(row).toContainText("high risk");
  await expect(page.getByText(target)).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await row.getByRole("link", { name: "Open run" }).click();
  await expect(page).toHaveURL(`${BASE}/activity/runs/${runId}`);
  const approvals = page.getByRole("region", { name: "Approvals" });
  await expect(approvals.getByText(toolId)).toBeVisible();
  await expect(approvals.getByText(target)).toHaveCount(0);
  await approvals.getByRole("button", { name: "Show" }).click();
  await expect(approvals.getByText(target)).toBeVisible();
  await expect(page.getByText("No steps yet")).toBeVisible();
  const detail = await new AxeBuilder({ page }).analyze();
  expect(detail.violations).toEqual([]);

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Cancel requested. The run stops at its next step.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
});

test("the status filter narrows the run list", async ({ page }, testInfo) => {
  await signIn(page);
  await seedApproval({
    target: `synthetic-filter-${Date.now()}-${testInfo.project.name}@example.test`,
  });
  await page.goto("/activity");
  await expect(page.getByRole("link", { name: "Chat reply" }).first()).toBeVisible();
  const isPhone = testInfo.project.name === "mobile";
  if (isPhone) {
    await page.getByRole("button", { name: "Filters" }).click();
  }
  const scope = isPhone
    ? page.getByRole("dialog", { name: "Filter activity" })
    : page.getByRole("group", { name: "Filters" });
  await scope.getByLabel("Status").selectOption("unfinished");
  if (isPhone) {
    await scope.getByRole("button", { name: "Show activity" }).click();
    await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
  }
  const rows = page.getByRole("main").getByRole("listitem");
  await expect(rows.getByText("Running").first()).toBeVisible();
  await expect(rows.getByText("Completed")).toHaveCount(0);
  const response = await page.request.get("/api/v1/activity?status=bogus");
  expect(response.status()).toBe(400);
  expect((await page.request.get("/api/v1/approvals/history")).status()).toBe(200);
});
