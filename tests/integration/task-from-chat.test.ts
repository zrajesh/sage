import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");

const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");
const { chatTools } = await import("@/server/modules/chat/tools");
const { resolveTimeframe } = await import("@/server/modules/tasks/timeframe");

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

type TaskRow = {
  id: string;
  title: string;
  project_id: string | null;
  scheduled_on: string | null;
  due_date: string | null;
  status: string;
};

const tasksTitled = (userId: string, title: string) =>
  withOwner(
    sql,
    userId,
    (tx) => tx<TaskRow[]>`
      select id, title, project_id, scheduled_on::text, due_date::text, status
      from tasks where title = ${title}`,
  );

function ask(input: {
  text: string;
  args: Record<string, unknown>;
  messageId?: string;
  userId?: string;
}) {
  const { text, args, messageId = uuidv7(), userId = owner } = input;
  const tools = chatTools({ db: sql, userId, runId: uuidv7(), messageId, ownerText: text });
  return tools.run({ id: "c1", name: "tasks.create", arguments: args });
}

let onboardingId = "";
let today = "";

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9801"],
    [stranger, "9802"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
  onboardingId = uuidv7();
  await withOwner(
    sql,
    owner,
    (tx) =>
      tx`insert into projects (id, user_id, name) values (${onboardingId}, ${owner}, 'Onboarding')`,
  );
  await withOwner(
    sql,
    stranger,
    (tx) =>
      tx`insert into projects (id, user_id, name) values (${uuidv7()}, ${stranger}, 'Garden')`,
  );
  const [row] = await sql<
    { today: string }[]
  >`select (now() at time zone 'UTC')::date::text as today`;
  today = row?.today ?? "";
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("tasks from conversation", () => {
  it("creates one task in the named project for the weekend and confirms from the stored task", async () => {
    const { block, text } = await ask({
      text: "Review the onboarding flow this weekend",
      args: {
        title: "Review the onboarding flow",
        project: "onboarding",
        timeframe: "this weekend",
      },
    });
    const rows = await tasksTitled(owner, "Review the onboarding flow");
    expect(rows).toHaveLength(1);
    const weekend = resolveTimeframe("this weekend", today);
    expect(weekend).toMatchObject({ kind: "dates" });
    const { scheduledOn, dueDate } = { scheduledOn: null, dueDate: null, ...weekend };
    expect(rows[0]).toMatchObject({
      project_id: onboardingId,
      status: "planned",
      scheduled_on: scheduledOn,
      due_date: dueDate,
    });
    expect(block).toMatchObject({
      status: "succeeded",
      target: "Review the onboarding flow",
      link: { kind: "task", id: rows[0]?.id },
    });
    expect(text).toMatch(/^Added the task: "Review the onboarding flow" in Onboarding, for \w+day/);
  });

  it("drops a timeframe the owner did not say: no invented deadline", async () => {
    const { text } = await ask({
      text: "Add a task to renew the passport",
      args: { title: "Renew the passport", timeframe: "tomorrow" },
    });
    const [row] = await tasksTitled(owner, "Renew the passport");
    expect(row).toMatchObject({ due_date: null, scheduled_on: null, status: "inbox" });
    expect(text).toContain("No date is set.");
  });

  it("asks when the timeframe is unclear and sets no date", async () => {
    const { text } = await ask({
      text: "Remind me to call the bank next Friday",
      args: { title: "Call the bank", timeframe: "next Friday" },
    });
    const [row] = await tasksTitled(owner, "Call the bank");
    expect(row?.due_date).toBeNull();
    expect(text).toContain('"next friday" does not name one clear day. When should it be done?');
  });

  it("creates one task per owner message, however often it is asked", async () => {
    const messageId = uuidv7();
    const text = "Add a task to sort the receipts";
    const first = await ask({ text, messageId, args: { title: "Sort the receipts" } });
    const { block, text: reply } = await ask({
      text,
      messageId,
      args: { title: "Sort receipts again" },
    });
    expect(await tasksTitled(owner, "Sort the receipts")).toHaveLength(1);
    expect(await tasksTitled(owner, "Sort receipts again")).toHaveLength(0);
    expect(block.link).toEqual(first.block.link);
    expect(reply).toMatch(/^This task was already added: "Sort the receipts"/);
  });
});

describe("tasks from conversation: projects, permissions and input", () => {
  it("links only the owner's existing projects and never creates one", async () => {
    await ask({
      text: "Add a task to plant tulips for the garden project",
      args: { title: "Plant tulips", project: "Garden" },
    });
    const [row] = await tasksTitled(owner, "Plant tulips");
    expect(row?.project_id).toBeNull();
    const projects = await withOwner(sql, owner, (tx) => tx`select id from projects`);
    expect(projects).toHaveLength(1);
  });

  it("follows the owner's permission and audits every outcome", async () => {
    await withOwner(
      sql,
      owner,
      (tx) =>
        tx`insert into tool_permissions (id, user_id, tool_id, mode) values (${uuidv7()}, ${owner}, 'tasks.create', 'off')`,
    );
    const { block } = await ask({
      text: "Add a task to wash the car",
      args: { title: "Wash the car" },
    });
    expect(block.status).toBe("refused");
    expect(await tasksTitled(owner, "Wash the car")).toHaveLength(0);
    await withOwner(sql, owner, (tx) => tx`delete from tool_permissions`);
    const actions = await withOwner(
      sql,
      owner,
      (tx) => tx<{ action: string }[]>`select action from audit_logs where target = 'tasks.create'`,
    );
    expect(actions.map(({ action }) => action)).toContain("tool.denied");
    expect(actions.map(({ action }) => action)).toContain("tool.ok");
  });

  it("rejects input that is not a task", async () => {
    const { block } = await ask({ text: "Add a task", args: { title: "" } });
    expect(block.status).toBe("failed");
  });
});
