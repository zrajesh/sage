import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import * as z from "zod/mini";
import { asUser } from "../helpers/db-actor";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const unique = () => `${Date.now().toString()}-${Math.random().toString(36).slice(2, 7)}`;

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/** Records a muted suggestion for a new project, as if the owner had muted it on Home. */
async function seedMuted(page: Page, name: string): Promise<string> {
  const created = await page.request.post("/api/v1/projects", {
    headers: { origin: BASE, "idempotency-key": crypto.randomUUID() },
    data: { name },
  });
  expect(created.ok()).toBe(true);
  const projectId = z.object({ id: z.string() }).parse(await created.json()).id;
  const title = `"${name}" has had no activity for 30 days`;
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const owner = await asUser(pool, null, async (client) => {
      await client.query("select set_config('app.github_id', '1001', true)");
      const { rows } = await client.query("select id from users where github_id = '1001'");
      return z.object({ id: z.string() }).parse(rows[0]).id;
    });
    await asUser(pool, owner, async (client) => {
      const evidence = [
        { label: name, detail: "", href: `/projects/${projectId}`, external: false },
      ];
      await client.query(
        `insert into suggestions (id, user_id, kind, subject_key, title, reason, evidence, weight,
           facts_hash, status, detected_at)
         values ($1, $2, 'inactive_project', $3, $4, 'Nothing has changed for 30 days.', $5, 100,
           $6, 'muted', now())`,
        [crypto.randomUUID(), owner, projectId, title, JSON.stringify(evidence), "b".repeat(64)],
      );
    });
  } finally {
    await pool.end();
  }
  return title;
}

/**
 * The level is shared by every test of the one test owner, so these tests answer the save
 * themselves instead of changing it (the service is covered by integration tests).
 */
async function answerSaves(page: Page, status: number): Promise<unknown[]> {
  const bodies: unknown[] = [];
  await page.route("**/api/v1/profile", async (route) => {
    if (route.request().method() !== "PATCH") {
      await route.fallback();
      return;
    }
    const body: unknown = route.request().postDataJSON();
    bodies.push(body);
    await route.fulfill({ status, json: status === 200 ? body : { error: "failed" } });
  });
  return bodies;
}

test("choosing an autonomy level saves it at once and says so", async ({ page }) => {
  await signIn(page);
  const bodies = await answerSaves(page, 200);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  const group = page.getByRole("radiogroup", { name: "Autonomy level" });
  await expect(group.getByRole("radio", { name: /Suggest only/u })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(group.getByText(/never sends, deletes or approves anything/u)).toBeVisible();

  await group.getByRole("radio", { name: /Act on low-risk internal items/u }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expect(
    group.getByRole("radio", { name: /Act on low-risk internal items/u }),
  ).toHaveAttribute("aria-checked", "true");
  expect(bodies).toEqual([{ autonomy: "act_low_risk" }]);
});

test("arrow keys only move focus; Space chooses the level", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard journey");
  await signIn(page);
  const bodies = await answerSaves(page, 200);
  await page.goto("/settings");
  const group = page.getByRole("radiogroup", { name: "Autonomy level" });
  const first = group.getByRole("radio", { name: /Suggest only/u });
  const second = group.getByRole("radio", { name: /Act on low-risk/u });
  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect(second).toBeFocused();
  await expect(first).toHaveAttribute("aria-checked", "true");
  expect(bodies).toEqual([]);
  await page.keyboard.press("Space");
  await expect(second).toHaveAttribute("aria-checked", "true");
  // The level shows at once; the save reaches the route a moment later.
  await expect.poll(() => bodies).toEqual([{ autonomy: "act_low_risk" }]);
});

test("a failed save says so and shows the saved level again", async ({ page }) => {
  await signIn(page);
  await answerSaves(page, 500);
  await page.goto("/settings");
  const group = page.getByRole("radiogroup", { name: "Autonomy level" });
  await group.getByRole("radio", { name: /Act on low-risk/u }).click();
  await expect(page.getByText("Could not save", { exact: true })).toBeVisible();
  await expect(group.getByRole("radio", { name: /Suggest only/u })).toHaveAttribute(
    "aria-checked",
    "true",
  );
});

test("a muted suggestion is listed and can be unmuted", async ({ page }) => {
  await signIn(page);
  const title = await seedMuted(page, `Loft ${unique()}`);
  await page.goto("/settings");
  const list = page.getByRole("list", { name: "Muted suggestions" });
  await expect(list.getByText(title)).toBeVisible();
  await list.getByRole("button", { name: `Unmute: ${title}` }).click();
  await expect(page.getByText(/^Unmuted\./u)).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  // Focus moves to the next muted item or to "Nothing is muted.", never to the page body.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (document.activeElement?.closest(
            "ul[aria-label='Muted suggestions'] > li, [data-removal-fallback]",
          ) ?? null) !== null,
      ),
    )
    .toBe(true);
  const muted = await page.request.get("/api/v1/suggestions?status=muted");
  expect(JSON.stringify(await muted.json())).not.toContain(title);
});

test("settings has no accessibility violations", async ({ page }) => {
  await signIn(page);
  await seedMuted(page, `Cellar ${unique()}`);
  await page.goto("/settings");
  await expect(page.getByRole("radiogroup", { name: "Autonomy level" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Muted suggestions" })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
