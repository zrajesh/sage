import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { z } from "zod";
import { asUser } from "../helpers/db-actor";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/** Puts one synthetic pending approval in front of the signed-in owner. */
async function seedApproval(target: string) {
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
        "insert into agent_runs (id, user_id) values (gen_random_uuid(), $1) returning id",
        [userId],
      );
      const runId = z.object({ id: z.string() }).parse(run.rows[0]).id;
      await client.query(
        `insert into approval_requests (id, user_id, run_id, tool_id, target, input, action_hash, risk, expires_at)
         values (gen_random_uuid(), $1, $2, 'email.send', $3, '{"subject":"Synthetic"}', '\\x01', 'high', now() + interval '10 minutes')`,
        [userId, runId, target],
      );
    });
  } finally {
    await pool.end();
  }
}

test("a pending approval can be reviewed and rejected from the sheet", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  const target = `synthetic-${Date.now()}@example.test`;
  await seedApproval(target);
  await page.getByRole("button", { name: "Approvals" }).first().click();
  const card = page
    .getByRole("dialog", { name: "Approvals" })
    .getByRole("region", { name: "Approval needed" })
    .filter({ hasText: target });
  await expect(card).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  await card.getByRole("button", { name: "Reject" }).click();
  await expect(card).toHaveCount(0);
});

test("approvals need a signed-in owner", async ({ request }) => {
  const response = await request.get("/api/v1/approvals");
  expect(response.status()).toBe(401);
});
