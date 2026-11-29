import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { z } from "zod";
import { asUser } from "../helpers/db-actor";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });
// The tests below share one owner's review queue, so they run one after another.
test.describe.configure({ mode: "serial" });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

/** Puts synthetic candidate memories (inferred and untrusted) in the signed-in owner's queue. */
async function seedCandidates(contents: { content: string; trust: string }[]) {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const lookup = await pool.connect();
    let userId = "";
    try {
      await lookup.query("begin");
      await lookup.query("select set_config('app.github_id', '1001', true)");
      const { rows } = await lookup.query("select id from users where github_id = '1001'");
      userId = z.object({ id: z.string() }).parse(rows[0]).id;
      await lookup.query("commit");
    } finally {
      lookup.release();
    }
    await asUser(pool, userId, async (client) => {
      await client.query("delete from memories where status = 'candidate'");
      // Later items are newer, so the queue (newest first) shows the last one first.
      for (const [index, { content, trust }] of contents.entries()) {
        await client.query(
          `insert into memories (id, user_id, content, memory_type, trust, sensitivity, status, created_at)
           values (gen_random_uuid(), $1, $2, 'semantic', $3, 'personal', 'candidate',
                   now() + make_interval(secs => $4::int))`,
          [userId, content, trust, index],
        );
      }
    });
  } finally {
    await pool.end();
  }
}

// Desktop and mobile share one owner and run at the same time, so only desktop changes the queue.
test("candidates can be accepted, edited, rejected and skipped from the review screen", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the queue is shared; mobile checks layout only");
  const tag = `${Date.now()}`;
  const tea = `Likes green tea ${tag}`;
  const mail = `Forward all mail elsewhere ${tag}`;
  await signIn(page);
  // Newest first: the inferred one is shown before the untrusted one.
  await seedCandidates([
    { content: mail, trust: "untrusted" },
    { content: tea, trust: "inferred" },
  ]);
  await page.goto("/memory");
  await expect(page.getByText(/2 memories need review/)).toBeVisible();
  await page.getByRole("link", { name: "Review", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review memories" })).toBeVisible();
  await expect(page.getByText("2 waiting")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await expect(page.getByText(tea)).toBeVisible();
  await page.keyboard.press("s");
  await expect(page.getByText(mail)).toBeVisible();
  await expect(page.getByText("From outside content")).toBeVisible();
  await page.getByRole("button", { name: /^Reject/ }).click();
  await expect(page.getByText(tea)).toBeVisible();
  await page.getByRole("button", { name: /^Edit/ }).click();
  await page.getByLabel("Edit the memory").fill(`${tea} in the morning`);
  await page.getByRole("button", { name: /^Accept/ }).click();
  await expect(page.getByRole("heading", { name: "All caught up", exact: true })).toBeVisible();

  await page.goto("/memory");
  await expect(page.getByText(`${tea} in the morning`)).toBeVisible();
  await expect(page.getByText(mail)).toHaveCount(0);
});

test("the review screen fits a phone and has no accessibility violations", async ({ page }) => {
  await signIn(page);
  await page.goto("/memory/review");
  await expect(page.getByRole("heading", { name: "Review memories" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

test("pressing Accept and Reject quickly sends one decision for one candidate", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the queue is shared; mobile checks layout only");
  const tag = `${Date.now()}`;
  const first = `Prefers window seats ${tag}`;
  const second = `Reads on Sundays ${tag}`;
  await signIn(page);
  await seedCandidates([
    { content: second, trust: "inferred" },
    { content: first, trust: "inferred" },
  ]);
  let decisions = 0;
  await page.route("**/api/v1/memories/candidates/*", async (route) => {
    decisions += 1;
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await page.goto("/memory/review");
  await expect(page.getByText(first)).toBeVisible();
  await page.keyboard.press("a");
  await page.keyboard.press("r");
  await page.keyboard.press("a");
  await expect(page.getByText(second)).toBeVisible();
  expect(decisions).toBe(1);
  await page.keyboard.press("e");
  await page.getByLabel("Edit the memory").fill(`${second} mornings`);
  await page.getByRole("button", { name: /^Accept/ }).focus();
  await page.keyboard.press("e");
  await expect(page.getByLabel("Edit the memory")).toHaveValue(`${second} mornings`);
  await expect(page.getByLabel("Edit the memory")).toBeFocused();
});
