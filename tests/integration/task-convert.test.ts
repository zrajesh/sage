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

const { addDependency, convertTask, createProjectId, createTaskId, day, patchTask } = api;
const { projectDetail, taskDetail } = api;
const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const stranger = uuidv7();
const make = (title: string, extra: Record<string, unknown> = {}) =>
  createTaskId(owner, { title, ...extra });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9731"],
    [stranger, "9732"],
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

describe("convert a task to a project milestone", () => {
  it("adds a milestone with the task's title and due date and archives the task", async () => {
    const projectId = await createProjectId(owner, "Convert garden");
    const due = day(9);
    const id = await make("Launch the beta", { projectId, dueDate: due });
    const { status, json } = await convertTask(owner, id, { version: 1 });
    expect(status).toBe(201);
    expect(json).toMatchObject({ projectId });
    const { milestones, activity } = await projectDetail(owner, projectId);
    expect(milestones).toEqual([
      expect.objectContaining({ title: "Launch the beta", dueDate: due, completedAt: null }),
    ]);
    expect(activity.map(({ kind }) => kind)).toContain("milestone_added");
    const { task, events } = await taskDetail(owner, id);
    expect(task.status).toBe("archived");
    expect(events.map(({ summary }) => summary).join(" ")).toContain(
      "Converted to the project milestone",
    );
  });

  it("refuses a repeated request with a stale version, so there is one milestone", async () => {
    const projectId = await createProjectId(owner, "Convert twice");
    const id = await make("Only once", { projectId });
    expect((await convertTask(owner, id, { version: 1 })).status).toBe(201);
    const again = await convertTask(owner, id, { version: 1 });
    expect(again).toMatchObject({ status: 409, json: { error: { code: "version_conflict" } } });
    expect((await projectDetail(owner, projectId)).milestones).toHaveLength(1);
  });

  it("gives a completed task a completed milestone", async () => {
    const projectId = await createProjectId(owner, "Convert done");
    const id = await make("Already shipped", { projectId });
    await patchTask(owner, id, { version: 1, status: "completed" });
    expect((await convertTask(owner, id, { version: 2 })).status).toBe(201);
    const [milestone] = (await projectDetail(owner, projectId)).milestones;
    expect(milestone?.completedAt).not.toBeNull();
  });

  it("refuses a task without a project, a subtask, open subtasks and waiting tasks", async () => {
    const loose = await make("No project");
    const noProject = await convertTask(owner, loose, { version: 1 });
    expect(noProject).toMatchObject({ status: 409, json: { error: { code: "not_convertible" } } });
    const projectId = await createProjectId(owner, "Convert refusals");
    const parent = await make("Has children", { projectId });
    const child = await make("A child", { parentId: parent });
    expect((await convertTask(owner, child, { version: 1 })).status).toBe(409);
    const withChild = await convertTask(owner, parent, { version: 1 });
    expect(JSON.stringify(withChild.json)).toContain("open subtasks");
    const blocker = await make("Blocks another", { projectId });
    const waiter = await make("Waits", { projectId });
    await addDependency(owner, waiter, blocker);
    const waited = await convertTask(owner, blocker, { version: 1 });
    expect(JSON.stringify(waited.json)).toContain("wait for this one");
    expect((await projectDetail(owner, projectId)).milestones).toHaveLength(0);
    expect((await taskDetail(owner, blocker)).task.status).toBe("inbox");
  });

  it("does not find another owner's task and rejects a missing version", async () => {
    const projectId = await createProjectId(owner, "Convert private");
    const id = await make("Mine", { projectId });
    expect((await convertTask(stranger, id, { version: 1 })).status).toBe(404);
    expect((await convertTask(owner, id, {})).status).toBe(400);
    expect((await taskDetail(owner, id)).task.status).not.toBe("archived");
  });
});
