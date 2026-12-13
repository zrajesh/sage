import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { seedModelUse, seedSmokeEvaluation } from "../helpers/seed-monitoring";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

const card = (page: Page, title: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: title, level: 2 }) });

test("the owner reaches monitoring from Activity and sees the week, quota and evaluation", async ({
  page,
}) => {
  await seedSmokeEvaluation();
  await signIn(page);
  await seedModelUse();
  await page.goto("/activity");
  await page.getByRole("link", { name: "Monitoring" }).click();
  await expect(page.getByRole("heading", { name: "Monitoring", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
  await expect(page.getByText("Tasks completed")).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "groq-large tokens used today" }),
  ).toBeVisible();
  await expect(page.getByText(/Smoke evaluation, 4 cases · finished/u)).toBeVisible();
  const scores = page.getByRole("list", { name: "Latest scores by route" }).getByRole("listitem");
  await expect(scores).toHaveText([/cloudflare.*Meets target/u, /retired-route.*Below target/u]);
  await expect(scores.nth(1)).toContainText("Passed 50% · safety 0% · 2 cases · median 850 ms");

  const runsCard = card(page, "Runs per day");
  await runsCard.getByText("Show as table").click();
  await expect(page.getByRole("table", { name: "Finished runs per day" })).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Finished runs per day" }).getByRole("row"),
  ).toHaveCount(15);

  const latency = card(page, "Model time by tier");
  await latency.getByText("Show as table").click();
  const latencyRows = latency.getByRole("table", { name: "Model time by tier, last 7 days" });
  await expect(latencyRows.getByRole("row", { name: /^Deep/u })).toContainText("4.2 s");
  const tokens = card(page, "Tokens by tier");
  await tokens.getByText("Show as table").click();
  await expect(
    tokens.getByRole("table", { name: "Tokens by tier, last 7 days" }).getByRole("row"),
  ).not.toHaveCount(1);

  await expect(page.getByRole("progressbar", { name: "Database used" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Workflow events used" })).toBeVisible();

  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  const results = await new AxeBuilder({ page }).include("main").analyze();
  expect(results.violations).toEqual([]);
});

test("the monitoring page and summary need a session", async ({ page, playwright }) => {
  await page.goto("/monitoring");
  await expect(page).toHaveURL(/\/sign-in/u);
  const visitor = await playwright.request.newContext({ baseURL: BASE });
  const response = await visitor.get("/api/v1/monitoring");
  expect(response.status()).toBe(401);
  await visitor.dispose();
});

test("the summary API answers the signed-in owner", async ({ page }) => {
  await signIn(page);
  const response = await page.request.get("/api/v1/monitoring");
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    quota: {
      routes: expect.arrayContaining([expect.objectContaining({ routeKey: "cloudflare" })]),
    },
  });
});

test("Run smoke evaluation shows its quota cost and reports the outcome", async ({ page }) => {
  await signIn(page);
  await page.goto("/monitoring");
  const evaluation = card(page, "Evaluation");
  await expect(evaluation.getByText(/^Uses about \d+ requests/u)).toBeVisible();
  // A real start would change the scores the test above checks while it runs in parallel; the
  // endpoint itself is covered by the integration tests, so the browser's post is answered here.
  const posted: string[] = [];
  await page.route("**/api/v1/monitoring/evaluations", async (route) => {
    posted.push(route.request().method());
    await route.fulfill({
      status: 303,
      headers: { location: "/monitoring?evaluation=queued#evaluation" },
    });
  });
  const button = evaluation.getByRole("button", { name: "Run smoke evaluation" });
  const box = await button.boundingBox();
  if (test.info().project.name === "mobile") {
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await button.click();
  await expect(page).toHaveURL(/evaluation=queued/u);
  expect(posted).toEqual(["POST"]);
  // The answered post started nothing, so no evaluation is running: a "started" notice left in
  // the address is stale and stays hidden (the real start opens its running row before answering;
  // the notice while it runs is covered by the view's unit tests).
  await expect(card(page, "Evaluation").getByText("Run smoke evaluation")).toBeVisible();
  await expect(page.getByText("Smoke evaluation started.")).toHaveCount(0);
  const results = await new AxeBuilder({ page }).include("main").analyze();
  expect(results.violations).toEqual([]);
});
