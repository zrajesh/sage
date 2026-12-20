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
  // Leaving mid-stream would stop the reply and record it as cancelled.
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);

  await page.goto("/activity");
  await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
  const rows = page.getByRole("main").getByRole("listitem");
  await expect(rows.getByText("Chat reply").first()).toBeVisible();
  await expect(rows.getByText("Completed").first()).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await page.getByRole("tab", { name: "Errors" }).click();
  await expect(page.getByRole("tab", { name: "Errors", selected: true })).toBeVisible();
  await expect(rows.getByText("Completed")).toHaveCount(0);
});

test.describe("in a browser whose time zone and language differ from the owner's profile", () => {
  test.use({ timezoneId: "Pacific/Kiritimati", locale: "de-DE" });

  test("runs are on the server's first paint, grouped by the profile's day (UTC)", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await signIn(page);
    await page.goto("/chat");
    await page.getByRole("button", { name: "New chat" }).first().click();
    await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
    await page.getByLabel("Message", { exact: true }).fill("zone probe");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByRole("list", { name: "Messages" }).getByText("Simulated reply to: zone probe"),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);

    // The test owner's profile zone is UTC; the browser's (UTC+14) is often a day ahead.
    const day = new Date().toISOString().slice(0, 10);
    const html = await (await page.request.get("/activity")).text();
    expect(html).toContain("Chat reply");
    expect(html).toContain(day);
    await page.goto("/activity");
    const wording = new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeZone: "UTC" });
    await expect(
      page.getByRole("heading", { level: 2, name: wording.format(new Date(`${day}T00:00:00Z`)) }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(errors).toEqual([]);
  });
});

test("activity needs a signed-in owner", async ({ request }) => {
  expect((await request.get("/api/v1/activity")).status()).toBe(401);
});

test("a run with a tool call opens its detail with steps, tool tab and copyable ID", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const title = `water the plants ${Date.now()}`;
  await page.getByLabel("Message", { exact: true }).fill(`Add a task to ${title}`);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page
      .getByRole("list", { name: "Messages" })
      .getByText(/Added the task/)
      .last(),
  ).toBeVisible();
  // Leaving mid-stream would stop the reply and record it as cancelled.
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);

  await page.goto("/activity");
  await page.getByRole("tab", { name: "Tool calls" }).click();
  await expect(page.getByRole("tab", { name: "Tool calls", selected: true })).toBeVisible();
  await page.getByRole("link", { name: "Chat reply" }).first().click();
  await expect(page).toHaveURL(/\/activity\/runs\/[0-9a-f-]{36}$/);
  const runId = page.url().split("/").pop() ?? "";

  await expect(page.getByRole("heading", { name: "Chat reply", level: 1 })).toBeVisible();
  await expect(page.getByText("Completed").first()).toBeVisible();
  await expect(page.getByText("You, in chat")).toBeVisible();
  // The owner's message was classified before the reply (AGT-1).
  const intent = page.getByText("Intent", { exact: true });
  await expect(intent.locator("xpath=following-sibling::dd")).toHaveText("Task");
  const steps = page.getByRole("list", { name: "Steps" });
  await expect(steps.getByText(/Model call/)).toBeVisible();
  await expect(steps.getByText("tasks.create")).toBeVisible();
  await steps.getByText("Details").last().click();
  await expect(steps.getByText("The tool ran and succeeded.")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await page.getByRole("button", { name: "Copy run ID" }).click();
  await expect(page.getByText("Run ID copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(runId);
  // A finished run offers no Cancel.
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
});

test("an unknown run shows a not-found state", async ({ page }) => {
  await signIn(page);
  await page.goto("/activity/runs/00000000-0000-4000-8000-000000000000");
  await expect(page.getByText("This run does not exist")).toBeVisible();
  expect((await page.request.get("/api/v1/activity/runs/not-a-uuid")).status()).toBe(404);
  const cancel = await page.request.post(
    "/api/v1/activity/runs/00000000-0000-4000-8000-000000000000/cancel",
    { headers: { origin: BASE } },
  );
  expect(cancel.status()).toBe(404);
});

test("a Load more page that answers after the filters changed is dropped", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Phones change filters in a sheet; the paging logic is the same");
  await signIn(page);
  const run = (id: string) => ({
    id,
    conversationId: null,
    driver: "stream",
    status: "completed",
    errorCode: null,
    createdAt: new Date().toISOString(),
    inputTokens: 1,
    outputTokens: 1,
    stepCount: 1,
    profile: "general",
    parentRunId: null,
  });
  let releaseOldPage: () => void = () => undefined;
  const oldPage = new Promise<void>((resolve) => {
    releaseOldPage = resolve;
  });
  // Synthetic pages, so the timing is exact: the unfiltered second page answers late.
  await page.route("**/api/v1/activity?*", async (route) => {
    const url = new URL(route.request().url());
    const { searchParams } = url;
    if (searchParams.get("status") === "failed") {
      await route.fulfill({ json: { items: [], nextCursor: null } });
      return;
    }
    if (searchParams.has("cursor")) {
      await oldPage;
      await route.fulfill({
        json: { items: [run("01900000-0000-7000-8000-000000000002")], nextCursor: null },
      });
      return;
    }
    await route.fulfill({
      json: { items: [run("01900000-0000-7000-8000-000000000001")], nextCursor: "next" },
    });
  });
  await page.goto("/activity");
  // The first page arrives with the server's HTML; a filter makes the browser read the pages.
  const filters = page.getByRole("group", { name: "Filters" });
  await expect(async () => {
    await filters.getByLabel("Source").selectOption("chat");
    await expect(page.getByRole("button", { name: "Load more" })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole("button", { name: "Load more" }).click();
  await filters.getByLabel("Status").selectOption("failed");
  await expect(page.getByText("No matching runs")).toBeVisible();
  releaseOldPage();
  // Give the late page time to land if it were going to.
  await page.waitForTimeout(500);
  await expect(page.getByText("No matching runs")).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
});

test("an unfinished run refreshes its status and steps until it finishes", async ({ page }) => {
  await signIn(page);
  const id = "01900000-0000-7000-8000-0000000000a1";
  // Started a little over two minutes ago, so the elapsed time reads in minutes and seconds.
  const started = new Date(Date.now() - 125_000).toISOString();
  let isDone = false;
  const step = (sequence: number) => ({
    id: `01900000-0000-7000-8000-00000000000${sequence}`,
    sequence,
    kind: "model",
    status: "ok",
    provider: "simulated",
    toolId: null,
    outcome: null,
    latencyMs: 120,
    inputTokens: 10,
    outputTokens: 5,
  });
  // Synthetic run: running with one step until `isDone`, then completed with two.
  await page.route(`**/api/v1/activity/runs/${id}/steps*`, async (route) => {
    await route.fulfill({
      json: { items: isDone ? [step(1), step(2)] : [step(1)], nextCursor: null },
    });
  });
  await page.route(`**/api/v1/activity/runs/${id}`, async (route) => {
    await route.fulfill({
      json: {
        id,
        conversationId: null,
        status: isDone ? "completed" : "running",
        driver: "workflow",
        errorCode: null,
        isTainted: false,
        intent: null,
        isCancelRequested: false,
        resumeAt: null,
        startedAt: started,
        updatedAt: isDone ? new Date().toISOString() : started,
        durationMs: isDone ? 2000 : null,
        inputTokens: isDone ? 20 : 10,
        outputTokens: isDone ? 10 : 5,
        models: ["simulated"],
        profile: "general",
        parentRunId: null,
        subRunIds: [],
        planChanges: [],
        approvals: [],
      },
    });
  });
  await page.goto(`/activity/runs/${id}`);
  const steps = page.getByRole("list", { name: "Steps" }).getByRole("listitem");
  await expect(steps).toHaveCount(1);
  // WF-2: a running run shows how long it has been going, and the time moves on by itself.
  const elapsed = page.locator("dt", { hasText: "Elapsed" }).locator("+ dd");
  await expect(elapsed).toHaveText(/^2 min \d+ s$/);
  const firstReading = await elapsed.textContent();
  await expect(elapsed).not.toHaveText(firstReading ?? "", { timeout: 3000 });
  isDone = true;
  // The screen asks again by itself (every 5 s while the run is unfinished).
  await expect(steps).toHaveCount(2, { timeout: 12_000 });
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await expect(page.locator("dt", { hasText: "Duration" }).locator("+ dd")).toHaveText("2 s");
  await expect(page.locator("dt", { hasText: "Elapsed" })).toHaveCount(0);
});
