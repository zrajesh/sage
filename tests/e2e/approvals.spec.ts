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

test("a decision being sent is busy, and one that never arrives keeps the card to try again", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/");
  const target = `synthetic-unsent-${Date.now()}@example.test`;
  await seedApproval({ target, toolId: "gmail.send" });
  await page.getByRole("button", { name: "Approvals" }).first().click();
  const card = page
    .getByRole("dialog", { name: "Approvals" })
    .getByRole("region", { name: "Approval needed" })
    .filter({ hasText: target });
  await expect(card).toBeVisible();
  const decision = "**/api/v1/approvals/*/decision";
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(decision, async (route) => {
    await held;
    await route.abort("connectionfailed");
  });
  const approve = card.getByRole("button", { name: "Approve" });
  const reject = card.getByRole("button", { name: "Reject" });
  await approve.click();
  // F5: the pressed button is busy and nothing else can be pressed while the answer is on its way.
  await expect(approve).toHaveAttribute("aria-busy", "true");
  await expect(approve).toBeDisabled();
  await expect(reject).toBeDisabled();
  release?.();
  await expect(page.getByText("Sage could not record your decision.")).toBeVisible();
  await expect(page.getByText("That request is no longer available")).toHaveCount(0);
  await expect(card).toBeVisible();
  await expect(approve).toBeEnabled();
  await expect(approve).not.toHaveAttribute("aria-busy", "true");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  // The toast stays and may cover the card's buttons, so it offers Try again itself.
  await page.unroute(decision);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
  await expect(card).toHaveCount(0);
});
