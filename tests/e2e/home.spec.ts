import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import * as z from "zod/mini";
import { asUser } from "../helpers/db-actor";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const created = z.object({ id: z.string() });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function post(page: Page, url: string, data: unknown): Promise<string> {
  const response = await page.request.post(url, {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data,
  });
  expect(response.ok()).toBe(true);
  return created.parse(await response.json()).id;
}

/** A pending approval and an unfinished run for the test owner, written as that owner. */
async function seedApprovalAndRun(target: string, input = '{"subject":"Synthetic"}') {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const client = await pool.connect();
    let userId = "";
    try {
      await client.query("begin");
      await client.query("select set_config('app.github_id', '1001', true)");
      const { rows } = await client.query("select id from users where github_id = '1001'");
      userId = z.object({ id: z.string() }).parse(rows[0]).id;
      await client.query("commit");
    } finally {
      client.release();
    }
    await asUser(pool, userId, async (client) => {
      const run = await client.query(
        "insert into agent_runs (id, user_id, status) values (gen_random_uuid(), $1, 'running') returning id",
        [userId],
      );
      const runId = created.parse(run.rows[0]).id;
      await client.query(
        // Created an hour ago so it lists first: Home shows the three oldest, and other tests running
        // at the same time add their own requests for the same owner.
        `insert into approval_requests (id, user_id, run_id, tool_id, target, input, action_hash, risk, expires_at, created_at)
         values (gen_random_uuid(), $1, $2, 'gmail.send', $3, $4, '\\x01', 'medium', now() + interval '10 minutes', now() - interval '1 hour')`,
        [userId, runId, target, input],
      );
    });
  } finally {
    await pool.end();
  }
}

/** Today's date in the owner's time zone, as the tasks API reports it. */
async function ownerToday(page: Page): Promise<string> {
  const response = await page.request.get("/api/v1/tasks?view=today");
  return z.object({ today: z.string() }).parse(await response.json()).today;
}

test("visitors without a session are sent to sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`Home shows approvals, today's tasks, running work and project health (${colorScheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await signIn(page);
    const name = `Home ${unique()}`;
    const today = await ownerToday(page);
    const projectId = await post(page, "/api/v1/projects", { name, objective: "Ship" });
    await post(page, `/api/v1/projects/${projectId}/milestones`, {
      title: "Overdue step",
      dueDate: "2020-01-02",
    });
    const taskTitle = `Due today ${unique()}`;
    await post(page, "/api/v1/tasks", { title: taskTitle, status: "planned", dueDate: today });
    const target = `home-${unique()}@example.test`;
    await seedApprovalAndRun(target);
    // The sections' first data is in the server's HTML, before any script runs (ADR-148).
    const html = await (await page.request.get("/")).text();
    expect(html).toContain(taskTitle);
    expect(html).toContain(name);

    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening)/ }),
    ).toBeVisible();
    const approvals = page.getByRole("region", { name: "Needs your approval" });
    await expect(approvals.getByText(`Send mail: “${target}”`)).toBeVisible();
    const tasks = page.getByRole("region", { name: "Today's tasks" });
    await expect(tasks.getByText(taskTitle)).toBeVisible();
    const running = page.getByRole("region", { name: "Running work" });
    await expect(running.getByText("Running").first()).toBeVisible();
    const health = page.getByRole("region", { name: "Project health" });
    const projectRow = health.getByRole("listitem").filter({ hasText: name });
    await expect(projectRow.getByText("Off track")).toBeVisible();
    await expect(projectRow.getByText('Finish or reschedule "Overdue step"')).toBeVisible();
    await expect(page.getByRole("region", { name: "Daily briefing" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);

    await approvals
      .getByRole("region", { name: `Approval needed: Send mail: “${target}”` })
      .getByRole("button", { name: "Reject" })
      .click();
    await expect(approvals.getByText(`Send mail: “${target}”`)).toHaveCount(0);

    await tasks.getByRole("checkbox", { name: `Complete: ${taskTitle}` }).check();
    await expect(page.getByText(`Completed: ${taskTitle}`)).toBeVisible();
  });
}

test("Add task on Home creates a task due today", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  const tasks = page.getByRole("region", { name: "Today's tasks" });
  await tasks.getByRole("button", { name: "Add task" }).click();
  const title = `Added from Home ${unique()}`;
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(tasks.getByText(title)).toBeVisible();
});

// Every section's first data arrives with the page (ADR-148); a section's later browser read can
// still fail, and only that section says so.
test("one failing section shows its own warning and Retry while the others keep their data", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/");
  const approvals = page.getByRole("region", { name: "Needs your approval" });
  await expect(approvals.getByRole("button", { name: "View all" })).toBeVisible();
  let isFailing = true;
  await page.route(/\/api\/v1\/approvals$/, async (route) => {
    if (!isFailing || route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 500,
      headers: { "content-type": "application/json", "x-request-id": "req_e2e_home" },
      body: JSON.stringify({
        error: { code: "internal", message: "x", requestId: "req_e2e_home", details: {} },
      }),
    });
  });
  // Closing the approvals sheet reloads Home's approvals.
  await approvals.getByRole("button", { name: "View all" }).click();
  const sheet = page.getByRole("dialog", { name: "Approvals" });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  const warning = approvals.getByRole("alert").filter({ hasText: "may be out of date" });
  await expect(warning).toBeVisible();
  await expect(warning.getByText("req_e2e_home")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Today's tasks" }).getByRole("button", { name: "Add task" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Project health" }).getByRole("alert")).toHaveCount(
    0,
  );
  isFailing = false;
  await warning.getByRole("button", { name: "Retry" }).click();
  await expect(warning).toHaveCount(0);
});

test("a compact approval with a long input asks to show it all before Approve", async ({
  page,
}) => {
  await signIn(page);
  const target = `Long input ${crypto.randomUUID()}`;
  const lines = Object.fromEntries(
    Array.from({ length: 8 }, (_, index) => [`line${index}`, `synthetic ${index}`]),
  );
  await seedApprovalAndRun(target, JSON.stringify({ ...lines, bcc: "hidden@example.com" }));
  await page.goto("/");
  const card = page
    .getByRole("region", { name: "Needs your approval" })
    .getByRole("region", { name: `Approval needed: Send mail: “${target}”` });
  await expect(card.getByRole("button", { name: "Approve" })).toBeDisabled();
  await card.getByRole("button", { name: "Show full input" }).click();
  await expect(card.getByText("hidden@example.com")).toBeVisible();
  await expect(card.getByRole("button", { name: "Approve" })).toBeEnabled();
  await card.getByRole("button", { name: "Reject" }).click();
  await expect(card).toHaveCount(0);
});

test("View all opens the approvals sheet", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await page
    .getByRole("region", { name: "Needs your approval" })
    .getByRole("button", { name: "View all" })
    .click();
  await expect(page.getByRole("dialog", { name: "Approvals" })).toBeVisible();
});
