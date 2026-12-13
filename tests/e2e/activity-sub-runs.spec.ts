import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const PARENT = "01900000-0000-7000-8000-0000000000b1";
const SUB = "01900000-0000-7000-8000-0000000000b2";

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/** A synthetic finished background run; `extra` sets its profile and its links. */
function run(id: string, extra: Record<string, unknown>) {
  const at = new Date().toISOString();
  return {
    id,
    conversationId: null,
    status: "completed",
    driver: "workflow",
    errorCode: null,
    isTainted: false,
    intent: null,
    isCancelRequested: false,
    resumeAt: null,
    startedAt: at,
    updatedAt: at,
    durationMs: 1500,
    inputTokens: 20,
    outputTokens: 10,
    models: ["simulated"],
    profile: "general",
    parentRunId: null,
    subRunIds: [],
    planChanges: [],
    approvals: [],
    ...extra,
  };
}

async function mockRuns(page: Page) {
  await page.route("**/api/v1/activity/runs/*/steps*", async (route) => {
    await route.fulfill({ json: { items: [], nextCursor: null } });
  });
  await page.route(`**/api/v1/activity/runs/${PARENT}`, async (route) => {
    await route.fulfill({ json: run(PARENT, { subRunIds: [SUB] }) });
  });
  await page.route(`**/api/v1/activity/runs/${SUB}`, async (route) => {
    await route.fulfill({
      json: run(SUB, { profile: "research", parentRunId: PARENT, isTainted: true }),
    });
  });
}

test("a sub-run names its profile and links to the run that delegated it, and back", async ({
  page,
}) => {
  await signIn(page);
  await mockRuns(page);
  await page.goto(`/activity/runs/${SUB}`);
  await expect(page.getByRole("heading", { level: 1, name: "Research sub-run" })).toBeVisible();
  await expect(page.getByText("Delegated by another run")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole("link", { name: "Open the run that delegated this" }).click();
  await expect(page).toHaveURL(new RegExp(`/activity/runs/${PARENT}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Background work" })).toBeVisible();
  await page.getByRole("link", { name: "Open sub-run" }).click();
  await expect(page).toHaveURL(new RegExp(`/activity/runs/${SUB}$`));
});

test("run detail lists the plan changes made after failed steps, with the calls not run", async ({
  page,
}) => {
  await signIn(page);
  await page.route("**/api/v1/activity/runs/*/steps*", async (route) => {
    await route.fulfill({ json: { items: [], nextCursor: null } });
  });
  await page.route(`**/api/v1/activity/runs/${PARENT}`, async (route) => {
    await route.fulfill({
      json: run(PARENT, {
        planChanges: [
          { toolId: "web.fetch", status: "failed", notRun: ["notes.create", "tasks.create"] },
          { toolId: "mail.send", status: "denied", notRun: [] },
        ],
      }),
    });
  });
  await page.goto(`/activity/runs/${PARENT}`);
  const changes = page.getByRole("list", { name: "Plan changes" });
  await expect(page.getByRole("heading", { level: 2, name: "Plan changes" })).toBeVisible();
  await expect(changes.getByRole("listitem")).toHaveCount(2);
  await expect(
    changes.getByText("Not run, as they were planned with it: notes.create, tasks.create."),
  ).toBeVisible();
  await expect(changes.getByText("was not approved")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
