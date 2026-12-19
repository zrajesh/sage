import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import * as z from "zod/mini";
import { asUser } from "../helpers/db-actor";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const unique = () => `${Date.now().toString()}-${Math.random().toString(36).slice(2, 7)}`;
const DAY_MS = 86_400_000;

async function ownerId(pool: pg.Pool): Promise<string> {
  return await asUser(pool, null, async (client) => {
    await client.query("select set_config('app.github_id', '1001', true)");
    const { rows } = await client.query("select id from users where github_id = '1001'");
    return z.object({ id: z.string() }).parse(rows[0]).id;
  });
}

/** Suggestions this worker seeded; resolved after each test so open ones do not pile up on Home. */
const seeded: string[] = [];

test.afterEach(async () => {
  const ids = seeded.splice(0);
  if (ids.length === 0) return;
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    await asUser(pool, await ownerId(pool), async (client) => {
      await client.query(
        "update suggestions set status = 'resolved' where id = any($1::uuid[]) and status = 'open'",
        [ids],
      );
    });
  } finally {
    await pool.end();
  }
});

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function createProject(page: Page, name: string): Promise<string> {
  const response = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name },
  });
  expect(response.ok()).toBe(true);
  return z.object({ id: z.string() }).parse(await response.json()).id;
}

/** Makes the project idle for 30 days and records the suggestion the daily scan would make. */
async function seedIdleProject(projectId: string, name: string) {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const owner = await ownerId(pool);
    await asUser(pool, owner, async (client) => {
      const idleSince = new Date(Date.now() - 30 * DAY_MS);
      await client.query("update projects set last_activity_at = $1 where id = $2", [
        idleSince,
        projectId,
      ]);
      const evidence = [
        {
          label: name,
          detail: "Last activity 30 days ago",
          href: `/projects/${projectId}`,
          external: false,
        },
      ];
      const id = crypto.randomUUID();
      seeded.push(id);
      await client.query(
        `insert into suggestions (id, user_id, kind, subject_key, title, reason, evidence, weight,
           facts_hash, status, detected_at)
         values ($1, $2, 'inactive_project', $3, $4, 'Nothing has changed on this project or its tasks for 30 days.',
           $5, 100, $6, 'open', now())
         on conflict (user_id, kind, subject_key) do nothing`,
        [
          id,
          owner,
          projectId,
          `"${name}" has had no activity for 30 days`,
          JSON.stringify(evidence),
          "a".repeat(64),
        ],
      );
    });
  } finally {
    await pool.end();
  }
}

/** After an item leaves the list, focus stays in the card (the next item or the empty message). */
async function expectFocusInside(page: Page, selector: string) {
  await expect
    .poll(() =>
      page.evaluate((within) => {
        const active = document.activeElement;
        return active !== null && active !== document.body && active.closest(within) !== null;
      }, selector),
    )
    .toBe(true);
}

async function suggestionFor(page: Page, name: string) {
  const name_ = `"${name}" has had no activity for 30 days`;
  const card = page.getByRole("region", { name: "Suggestions" });
  // Home shows the top three; a test running at the same time may briefly hold those places.
  await expect(async () => {
    if (!(await card.getByText(name_).isVisible())) {
      await page.reload();
      await expect(card.getByText(name_)).toBeVisible({ timeout: 3000 });
    }
  }).toPass({ timeout: 20_000 });
  return card.getByRole("listitem").filter({ hasText: name_ }).first();
}

test("a suggestion shows its evidence, and Do it adds a task for the project", async ({ page }) => {
  await signIn(page);
  const name = `Shed ${unique()}`;
  const projectId = await createProject(page, name);
  await seedIdleProject(projectId, name);
  await page.goto("/");

  const item = await suggestionFor(page, name);
  await expect(item.getByRole("link", { name: new RegExp(name, "u") })).toHaveAttribute(
    "href",
    `/projects/${projectId}`,
  );
  await expect(item.getByText("Adds a task to choose the project's next step")).toBeVisible();
  await item.getByRole("button", { name: "Do it" }).click();

  await expect(page.getByText("Done", { exact: true })).toBeVisible();
  await expect(page.getByText(`"${name}" has had no activity for 30 days`)).toHaveCount(0);
  const tasks = await page.request.get(`/api/v1/tasks?view=open`);
  expect(JSON.stringify(await tasks.json())).toContain(`Choose the next step for \\"${name}\\"`);
});

test("Dismiss and Mute remove a suggestion from Home", async ({ page }) => {
  await signIn(page);
  const first = `Attic ${unique()}`;
  const second = `Porch ${unique()}`;
  for (const name of [first, second]) {
    await seedIdleProject(await createProject(page, name), name);
  }
  await page.goto("/");

  await (await suggestionFor(page, first)).getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Dismissed", { exact: true })).toBeVisible();
  await expect(page.getByText(`"${first}" has had no activity for 30 days`)).toHaveCount(0);
  await expectFocusInside(page, "section[aria-labelledby='home-suggestions']");

  const item = await suggestionFor(page, second);
  await item.getByRole("button", { name: /More actions for/u }).click();
  await page.getByRole("menuitem", { name: "Mute this suggestion" }).click();
  await expect(page.getByText("Muted", { exact: true })).toBeVisible();
  await expect(page.getByText(`"${second}" has had no activity for 30 days`)).toHaveCount(0);
  await expectFocusInside(page, "section[aria-labelledby='home-suggestions']");

  const muted = await page.request.get("/api/v1/suggestions?status=muted");
  expect(JSON.stringify(await muted.json())).toContain(second);
});

test("the suggestions card has no accessibility violations", async ({ page }) => {
  await signIn(page);
  const name = `Barn ${unique()}`;
  await seedIdleProject(await createProject(page, name), name);
  await page.goto("/");
  await suggestionFor(page, name);
  const results = await new AxeBuilder({ page })
    .include("section[aria-labelledby='home-suggestions']")
    .analyze();
  expect(results.violations).toEqual([]);
});
