import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");

const api = await import("../helpers/tasks-api");
const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");

const { createTaskId, createProjectId, day, listIds, listRaw, patchTask, taskDetail } = api;
const { openTaskCounts } = api;
const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9711"],
    [stranger, "9712"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("the open list", () => {
  it("lists every task that still needs work, and nothing finished", async () => {
    const inbox = await createTaskId(owner, { title: "Open inbox" });
    const planned = await createTaskId(owner, { title: "Open planned", status: "planned" });
    const started = await createTaskId(owner, { title: "Open started", status: "in_progress" });
    const done = await createTaskId(owner, { title: "Open done" });
    const { task } = await taskDetail(owner, done);
    await patchTask(owner, done, { status: "completed", version: task.version });
    const ids = await listIds(owner, "?view=open");
    expect(ids).toEqual(expect.arrayContaining([inbox, planned, started]));
    expect(ids).not.toContain(done);
  });

  it("filters to one project for the project Tasks tab", async () => {
    const projectId = await createProjectId(owner, "Kitchen");
    const inProject = await createTaskId(owner, { title: "Pick tiles", projectId });
    const elsewhere = await createTaskId(owner, { title: "Not kitchen" });
    const ids = await listIds(owner, `?view=open&projectId=${projectId}`);
    expect(ids).toEqual([inProject]);
    expect(ids).not.toContain(elsewhere);
  });
});

describe("planned tasks without a date", () => {
  it("are listed last in Upcoming instead of vanishing from every view", async () => {
    const dated = await createTaskId(owner, { title: "Dated", dueDate: day(3) });
    const undated = await createTaskId(owner, { title: "Undated", status: "planned" });
    const inbox = await createTaskId(owner, { title: "Still in inbox" });
    const ids = await listIds(owner, "?view=upcoming");
    expect(ids.indexOf(dated)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(undated)).toBeGreaterThan(ids.indexOf(dated));
    expect(ids).not.toContain(inbox);
  });
});

describe("searching titles", () => {
  it("matches words in the title ignoring case", async () => {
    const id = await createTaskId(owner, { title: "Renew the Passport" });
    expect(await listIds(owner, "?view=open&search=passport")).toEqual([id]);
  });

  it("treats like-pattern characters literally", async () => {
    const percent = await createTaskId(owner, { title: "Raise rate by 5% soon" });
    await createTaskId(owner, { title: "Raise rate by 50 soon" });
    expect(await listIds(owner, `?view=open&search=${encodeURIComponent("5%")}`)).toEqual([
      percent,
    ]);
    expect(await listIds(owner, "?view=open&search=a_b")).toEqual([]);
  });

  it("refuses an over-long search and unknown views", async () => {
    expect((await listRaw(owner, `?view=open&search=${"x".repeat(101)}`)).status).toBe(400);
    expect((await listRaw(owner, "?view=everything")).status).toBe(400);
  });

  it("never finds another owner's tasks", async () => {
    await createTaskId(owner, { title: "Private dentist visit" });
    expect(await listIds(stranger, "?view=open&search=dentist")).toEqual([]);
  });
});

describe("open task counts on projects", () => {
  it("counts open top-level tasks only, and zero for a project without tasks", async () => {
    const projectId = await createProjectId(owner, "Counted");
    const empty = await createProjectId(owner, "Nothing yet");
    const parent = await createTaskId(owner, { title: "Counted one", projectId });
    await createTaskId(owner, { title: "Counted two", projectId, status: "in_progress" });
    await createTaskId(owner, { title: "Sub, not counted", parentId: parent });
    const done = await createTaskId(owner, { title: "Done, not counted", projectId });
    const { task } = await taskDetail(owner, done);
    await patchTask(owner, done, { status: "completed", version: task.version });
    const counts = await openTaskCounts(owner);
    expect(counts.get(projectId)).toBe(2);
    expect(counts.get(empty)).toBe(0);
  });
});
