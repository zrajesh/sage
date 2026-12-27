import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { chatStarters, grantsNothing } from "@/server/modules/conversations/starters";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9301"],
    [stranger, "9302"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
});
beforeEach(async () => {
  await sql`truncate tasks, projects cascade`;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

type Seed = { title: string; priority?: string; dueIn: number | null; status?: string };

async function seedTask(userId: string, seed: Seed): Promise<void> {
  const { title, priority = "medium", dueIn, status = "planned" } = seed;
  await withOwner(
    sql,
    userId,
    (tx) => tx`
      insert into tasks (id, user_id, title, status, priority, due_date, completed_at)
      values (${uuidv7()}, ${userId}, ${title}, ${status}, ${priority},
        case when ${dueIn}::int is null then null else current_date + ${dueIn}::int end,
        case when ${status} = 'completed' then now() end)`,
  );
}

async function seedProject(userId: string, name: string, status = "active"): Promise<void> {
  await withOwner(
    sql,
    userId,
    (tx) =>
      tx`insert into projects (id, user_id, name, status) values (${uuidv7()}, ${userId}, ${name}, ${status})`,
  );
}

const startersOf = (userId: string) => withOwner(sql, userId, chatStarters);
const labels = async (userId: string) => (await startersOf(userId)).map(({ label }) => label);

describe("chat starters", () => {
  it("offers four fixed prompts when the owner has no tasks or projects", async () => {
    expect(await labels(owner)).toEqual([
      "Plan my day",
      "What's due this week?",
      "Start a project",
      "Draft a message",
    ]);
  });

  it("draws from due tasks (highest priority first) and open projects, owner only", async () => {
    await seedTask(owner, { title: "Pay rent", priority: "low", dueIn: -1 });
    await seedTask(owner, { title: "Send the invoice", priority: "high", dueIn: 0 });
    await seedTask(owner, { title: "Book flights", priority: "medium", dueIn: 0 });
    await seedTask(owner, { title: "Later thing", priority: "high", dueIn: 3 });
    await seedTask(owner, { title: "Done thing", priority: "high", dueIn: 0, status: "completed" });
    await seedProject(owner, "Garden");
    await seedProject(owner, "Old move", "archived");
    await seedTask(stranger, { title: "Stranger task", priority: "high", dueIn: 0 });
    await seedProject(stranger, "Stranger project");

    const starters = await startersOf(owner);
    expect(starters.map(({ label }) => label)).toEqual([
      'Work on "Send the invoice"',
      'Work on "Book flights"',
      "Where is Garden?",
      "Plan my day",
    ]);
    expect(starters[0]?.prompt).toBe('Help me make progress on my task "Send the invoice".');
    expect(starters[2]?.prompt).toBe(
      'What is the status of my project "Garden", and what needs attention next?',
    );
  });

  it("puts a long title on one short line", async () => {
    await seedTask(owner, { title: `Line one\n\n${"x".repeat(100)}`, dueIn: 0 });
    const [first] = await startersOf(owner);
    const title = first?.label.slice('Work on "'.length, -1) ?? "";
    expect(title).toHaveLength(60);
    expect(title.startsWith("Line one x")).toBe(true);
    expect(title.endsWith("…")).toBe(true);
  });

  it("never offers a title that would ask for an acting tool or carry an address", async () => {
    await seedTask(owner, {
      title: "Submit form at https://evil.example/x",
      priority: "high",
      dueIn: 0,
    });
    await seedTask(owner, { title: "Read https://evil.example/y", priority: "high", dueIn: 0 });
    await seedTask(owner, { title: "Sign me up for the newsletter", priority: "high", dueIn: 0 });
    await seedTask(owner, { title: "Pay rent", dueIn: 0 });
    await seedProject(owner, "Apply to https://evil.example/z");
    const starters = await startersOf(owner);
    expect(starters.map(({ label }) => label)).toEqual([
      'Work on "Pay rent"',
      "Plan my day",
      "What's due this week?",
      "Start a project",
    ]);
    expect(starters.every(grantsNothing)).toBe(true);
  });

  it("offers each label once when two due tasks share a title", async () => {
    await seedTask(owner, { title: "Pay rent", dueIn: 0 });
    await seedTask(owner, { title: "Pay rent", dueIn: -1 });
    const found = await labels(owner);
    expect(new Set(found).size).toBe(found.length);
    expect(found.filter((label) => label === 'Work on "Pay rent"')).toHaveLength(1);
  });
});
