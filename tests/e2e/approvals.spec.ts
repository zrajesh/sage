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

test("a pending approval can be reviewed and rejected from the sheet", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  const target = `synthetic-${Date.now()}@example.test`;
  const runId = await seedApproval({ target, toolId: "gmail.send" });
  await page.getByRole("button", { name: "Approvals" }).first().click();
  const card = page
    .getByRole("dialog", { name: "Approvals" })
    .getByRole("region", { name: "Approval needed" })
    .filter({ hasText: target });
  await expect(card).toBeVisible();
  // TOOL-4: the action in plain words and who asked, linked to it; never the tool ID.
  await expect(card.getByText(`Send mail: “${target}”`)).toBeVisible();
  await expect(card).not.toContainText("gmail.send");
  await expect(card.getByText("Requested by")).toBeVisible();
  await expect(card.getByRole("link", { name: "A background run" })).toHaveAttribute(
    "href",
    `/activity/runs/${runId}`,
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await card.getByRole("button", { name: "Reject" }).click();
  await expect(card).toHaveCount(0);
});

test("an approval names the untrusted content the run read, in words (security 4)", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/");
  const target = `synthetic-${Date.now()}@example.test`;
  await seedApproval({
    target,
    toolId: "gmail.send",
    untrustedSources: ["gmail.read_thread", "browser.open_page"],
  });
  await page.getByRole("button", { name: "Approvals" }).first().click();
  const card = page
    .getByRole("dialog", { name: "Approvals" })
    .getByRole("region", { name: "Approval needed" })
    .filter({ hasText: target });
  await expect(card.getByText("Read untrusted sources")).toBeVisible();
  await expect(card.getByRole("listitem")).toHaveText(["Email", "Web pages"]);
  await expect(card).not.toContainText("read_thread");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test("an approval marks the untrusted content screening flagged (security 4 rule 7)", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/");
  const target = `synthetic-flagged-${Date.now()}@example.test`;
  await seedApproval({
    target,
    toolId: "gmail.send",
    untrustedSources: ["gmail.read_thread", "browser.open_page"],
    flaggedSources: ["browser.open_page"],
  });
  await page.getByRole("button", { name: "Approvals" }).first().click();
  const card = page
    .getByRole("dialog", { name: "Approvals" })
    .getByRole("region", { name: "Approval needed" })
    .filter({ hasText: target });
  await expect(card.getByText("Screening found text that may try to steer Sage")).toBeVisible();
  await expect(card.getByRole("listitem")).toHaveText(["Email", "Web pages Flagged"]);
  await expect(card.getByRole("button", { name: "Approve" })).toBeEnabled();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
});

test("approvals need a signed-in owner", async ({ request }) => {
  const response = await request.get("/api/v1/approvals");
  expect(response.status()).toBe(401);
});
