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
const { asksForTask } = await import("@/server/modules/tasks/service");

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
  isTainted?: boolean;
}) {
  const { text, args, messageId = uuidv7(), userId = owner, isTainted = false } = input;
  const tools = chatTools({
    ...{ db: sql, userId, runId: uuidv7(), conversationId: uuidv7() },
    ...{ messageId, ownerText: text },
  });
  return tools.run({ id: "c1", name: "tasks.create", arguments: args }, isTainted);
}

const eventsOf = (taskId: string) =>
  withOwner(
    sql,
    owner,
    (tx) => tx<{ summary: string }[]>`select summary from task_events where task_id = ${taskId}`,
  );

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
    // On a Sunday "this weekend" is that one day, so the reply names a due day, not a range.
    const when = scheduledOn === dueDate ? "due" : "for";
    expect(text).toMatch(
      new RegExp(`^Added the task: "Review the onboarding flow" in Onboarding, ${when} \\w+day`),
    );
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
    expect(text).toContain('"next Friday" does not name one clear day. When should it be done?');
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

describe("tasks from conversation: several calls and documents read", () => {
  it("creates both tasks when one message asks for two, and repeats neither on retry", async () => {
    const messageId = uuidv7();
    const text = "Add tasks to water the ferns and to oil the hinges";
    const reply = () => {
      const tools = chatTools({
        db: sql,
        userId: owner,
        runId: uuidv7(),
        conversationId: uuidv7(),
        messageId,
        ownerText: text,
      });
      return Promise.all([
        tools.run({ id: "c1", name: "tasks.create", arguments: { title: "Water the ferns" } }),
        tools.run({ id: "c2", name: "tasks.create", arguments: { title: "Oil the hinges" } }),
      ]);
    };
    const first = await reply();
    expect(first.map(({ block }) => block.status)).toEqual(["succeeded", "succeeded"]);
    expect(first[0].block.link).not.toEqual(first[1].block.link);
    const again = await reply();
    expect(again.map(({ text: line }) => line.startsWith("This task was already added"))).toEqual([
      true,
      true,
    ]);
    expect(await tasksTitled(owner, "Water the ferns")).toHaveLength(1);
    expect(await tasksTitled(owner, "Oil the hinges")).toHaveLength(1);
  });

  it("refuses a task the owner did not ask for when the reply read documents", async () => {
    const { block, text } = await ask({
      text: "Summarise the onboarding notes",
      args: { title: "Wire the deposit to the new account" },
      isTainted: true,
    });
    expect(block.status).toBe("refused");
    expect(text).toContain("you did not ask for a task");
    expect(await tasksTitled(owner, "Wire the deposit to the new account")).toHaveLength(0);
  });

  it("creates an asked-for task in a reply that read documents and marks it in the history", async () => {
    const { block } = await ask({
      text: "Read the notes and add a task for the follow-up",
      args: { title: "Follow up on the notes" },
      isTainted: true,
    });
    expect(block.status).toBe("succeeded");
    const [row] = await tasksTitled(owner, "Follow up on the notes");
    const events = await eventsOf(row?.id ?? "");
    expect(events.map(({ summary }) => summary).join(" ")).toContain("read documents");
  });

  it("creates a task named in the owner's own words when the reply read documents", async () => {
    const { block } = await ask({
      text: "Review the pricing page this weekend",
      args: { title: "Review the pricing page", timeframe: "this weekend" },
      isTainted: true,
    });
    expect(block.status).toBe("succeeded");
  });

  it("reads a task request only from the owner's words", () => {
    for (const text of [
      "Add a task to call Sam",
      "remind me to stretch",
      "Put it on my list",
      "add this to my to-do list",
      "Don't let me forget the keys",
    ]) {
      expect(asksForTask(text)).toBe(true);
    }
    for (const text of ["Summarise this document", "What does the report say about Q3?"]) {
      expect(asksForTask(text)).toBe(false);
    }
    expect(
      asksForTask("Review the onboarding flow this weekend", "Review the onboarding flow"),
    ).toBe(true);
    expect(asksForTask("Summarise the onboarding notes", "Wire the deposit to the account")).toBe(
      false,
    );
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

describe("tasks from conversation: retry after a deletion", () => {
  it("says the task was deleted, and adds nothing, when a retry follows a deletion", async () => {
    const messageId = uuidv7();
    const text = "Add a task to return the library books";
    const args = { title: "Return the library books" };
    const first = await ask({ text, args, messageId });
    expect(first.block.status).toBe("succeeded");
    await withOwner(sql, owner, (tx) => tx`delete from tasks where title = ${args.title}`);
    const { block, text: reply } = await ask({ text, args, messageId });
    expect(block).toMatchObject({ status: "succeeded", link: null, target: args.title });
    expect(block.summary).toBe("Task added earlier, since deleted. Not added again.");
    expect(reply).toBe(
      'The task "Return the library books" was added for this message earlier and has since ' +
        "been deleted, so I did not add it again. Ask in a new message if you want it back.",
    );
    expect(await tasksTitled(owner, args.title)).toHaveLength(0);
  });
});
