import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import * as z from "zod/mini";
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
type Seed = { content: string; trust: string; replaces?: string; excerpt?: string };

async function seedCandidates(contents: Seed[]) {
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
      // Later items are newer, so the queue (newest first) shows the last one first. They are
      // dated an hour ahead so candidates other specs add for the same owner meanwhile (chat
      // replies extract memories) always sort after them.
      for (const [index, { content, trust, replaces, excerpt }] of contents.entries()) {
        // A candidate that replaces an active memory: the active one is shown as "Current".
        const replaced =
          replaces === undefined
            ? null
            : z.object({ id: z.string() }).parse(
                (
                  await client.query(
                    `insert into memories (id, user_id, content, memory_type, trust, sensitivity, status)
                     values (gen_random_uuid(), $1, $2, 'semantic', 'owner_stated', 'personal', 'active')
                     returning id`,
                    [userId, replaces],
                  )
                ).rows[0],
              ).id;
        const { rows } = await client.query(
          `insert into memories (id, user_id, content, memory_type, trust, sensitivity, status, created_at, supersedes_id, version)
           values (gen_random_uuid(), $1, $2, 'semantic', $3, 'personal', 'candidate',
                   now() + interval '1 hour' + make_interval(secs => $4::int), $5, $6) returning id`,
          [userId, content, trust, index, replaced, replaced === null ? 1 : 2],
        );
        if (excerpt !== undefined) {
          // The candidate came from a conversation; the review card quotes it.
          await client.query(
            `with chat as (insert into conversations (id, user_id, title) values (gen_random_uuid(), $1, 'Seeded') returning id)
             insert into memory_sources (id, user_id, memory_id, kind, conversation_id, excerpt)
             select gen_random_uuid(), $1, $2, 'conversation', chat.id, $3 from chat`,
            [userId, z.object({ id: z.string() }).parse(rows[0]).id, excerpt],
          );
        }
      }
    });
  } finally {
    await pool.end();
  }
}

/** Whether the second element sits beside the first ("row") or below it ("column"). */
async function layoutOf(first: Locator, second: Locator): Promise<string> {
  const [one, two] = [await first.boundingBox(), await second.boundingBox()];
  if (one === null || two === null) throw new Error("element is not on screen");
  const { x: left, y: top } = one;
  const { x: otherLeft, y: otherTop } = two;
  if (top === otherTop && left < otherLeft) return "row";
  if (left === otherLeft && top < otherTop) return "column";
  return "other";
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

test("a candidate that would replace a memory shows current and proposed side by side", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the queue is shared; mobile checks layout only");
  const tag = `${Date.now()}`;
  const before = `Lives in Lisbon ${tag}`;
  const after = `Lives in Porto ${tag}`;
  await signIn(page);
  const excerpt = `We moved to Porto last month ${tag}`;
  await seedCandidates([{ content: after, trust: "inferred", replaces: before, excerpt }]);
  await page.goto("/memory/review");
  const source = page.getByRole("region", { name: "Source" });
  await expect(source.getByText(excerpt)).toBeVisible();
  await expect(source.getByText(/From a conversation/)).toBeVisible();
  await expect(source.getByRole("link", { name: "Open conversation" })).toHaveAttribute(
    "href",
    /^\/chat\/[0-9a-f-]{36}$/,
  );
  const current = page.getByRole("region", { name: "Current memory" });
  const proposed = page.getByRole("region", { name: "Proposed memory" });
  await expect(current).toContainText(before);
  await expect(proposed).toContainText(after);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
  expect(await layoutOf(current, proposed)).toBe("row");

  // On a phone the two stack, current above proposed.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await layoutOf(current, proposed)).toBe("column");
  // Large Accept and Reject sit in a bar at the bottom of the phone screen.
  const decide = page.getByRole("group", { name: "Decide" });
  await expect(decide.getByRole("button", { name: "Reject" })).toBeVisible();
  const box = await decide.getByRole("button", { name: "Accept" }).boundingBox();
  expect(box?.y ?? 0).toBeGreaterThan(844 - 160);

  await page.getByRole("button", { name: /^Accept/ }).click();
  await expect(page.getByRole("heading", { name: "All caught up", exact: true })).toBeVisible();
  await page.goto("/memory");
  await expect(page.getByText(after)).toBeVisible();
  await expect(page.getByText(before)).toHaveCount(0);
});

test("review keys do nothing behind an open dialog or after G", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the queue is shared; mobile checks layout only");
  const candidate = `Takes the stairs ${Date.now()}`;
  await signIn(page);
  await seedCandidates([{ content: candidate, trust: "inferred" }]);
  let decisions = 0;
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() !== "GET" && pathname.startsWith("/api/v1/memories/candidates/")) {
      decisions += 1;
    }
  });
  await page.goto("/memory/review");
  await expect(page.getByText(candidate)).toBeVisible();
  // Shortcut help is a dialog: R and A belong to it while it is open.
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("r");
  await page.keyboard.press("a");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.keyboard.press("g");
  await page.keyboard.press("e");
  await expect(page.getByText(candidate)).toBeVisible();
  await expect(page.getByLabel("Edit the memory")).toHaveCount(0);
  expect(decisions).toBe(0);
});
