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

const { createTask, createTaskId, createProjectId, day, listIds, listView, patchTask } = api;
const { taskDetail, taskStatus } = api;
const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

const countTasks = async (title: string) => {
  const [row] = await withOwner(
    sql,
    owner,
    (tx) =>
      tx<{ count: number }[]>`select count(*)::int as count from tasks where title = ${title}`,
  );
  return row?.count;
};
const eventKinds = async (id: string) =>
  (await taskDetail(owner, id)).events.map(({ kind }) => kind);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9701"],
    [stranger, "9702"],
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

describe("editing returns the new version", () => {
  it("answers each edit with the version the next edit must send, unchanged for a no-op", async () => {
    const id = await createTaskId(owner, { title: "Chain my edits" });
    const first = await patchTask(owner, id, { priority: "high", version: 1 });
    expect(first.json).toEqual({ status: "updated", version: 2 });
    const second = await patchTask(owner, id, { title: "Chained", version: 2 });
    expect(second.json).toEqual({ status: "updated", version: 3 });
    const same = await patchTask(owner, id, { title: "Chained", version: 3 });
    expect(same.json).toEqual({ status: "updated", version: 3 });
  });
});

describe("creating tasks", () => {
  it("creates a task in the inbox at version 1 with a creation event", async () => {
    const result = await createTask(owner, { title: "Water the ferns" });
    expect(result.status).toBe(201);
    const id = api.idOf(result);
    const { task, events } = await taskDetail(owner, id);
    expect(task).toMatchObject({
      status: "inbox",
      priority: "medium",
      version: 1,
      isOverdue: false,
    });
    expect(events.map(({ kind }) => kind)).toEqual(["task_created"]);
    expect(await listIds(owner, "?view=inbox")).toContain(id);
  });

  it("creates one task for a retried request and requires an Idempotency-Key", async () => {
    const key = uuidv7();
    const first = await createTask(owner, { title: "Retried once" }, key);
    expect(await createTask(owner, { title: "Retried once" }, key)).toEqual(first);
    expect(await countTasks("Retried once")).toBe(1);
    expect((await createTask(owner, { title: "Other body" }, key)).status).toBe(409);
    expect((await createTask(owner, { title: "No key" }, null)).status).toBe(400);
  });

  it("validates bodies: empty title, unknown status, dates out of order, unknown project", async () => {
    expect((await createTask(owner, { title: "  " })).status).toBe(400);
    expect((await createTask(owner, { title: "Done already", status: "completed" })).status).toBe(
      400,
    );
    const reversed = { title: "Backwards", scheduledOn: day(3), dueDate: day(1) };
    expect((await createTask(owner, reversed)).status).toBe(400);
    const unknown = await createTask(owner, { title: "Lost", projectId: uuidv7() });
    expect(unknown).toMatchObject({ status: 400, json: { error: { code: "invalid_input" } } });
  });

  it("links a task to a project and shows the project's name", async () => {
    const projectId = await createProjectId(owner, "Onboarding flow");
    const body = {
      title: "Review the onboarding flow",
      projectId,
      scheduledOn: day(2),
      dueDate: day(3),
    };
    const { task } = await taskDetail(owner, await createTaskId(owner, body));
    expect(task).toMatchObject({ projectId, projectName: "Onboarding flow", dueDate: day(3) });
  });
});

describe("task views", () => {
  it("puts due and overdue work in Today, future and undated planned work in Upcoming", async () => {
    const projectId = await createProjectId(owner, "Views");
    const make = (title: string, extra: object) =>
      createTaskId(owner, { title, projectId, status: "planned", ...extra });
    const overdue = await make("Overdue", { dueDate: day(-2) });
    const dueToday = await make("Due today", { dueDate: day(0) });
    const startedToday = await make("Started today", { scheduledOn: day(0), dueDate: day(4) });
    const later = await make("Later", { scheduledOn: day(5), dueDate: day(6) });
    const undated = await make("Undated", {});
    const today = await listView(owner, `?view=today&projectId=${projectId}`);
    expect(today.items.map(({ id }) => id)).toEqual([overdue, dueToday, startedToday]);
    expect(today.items.map(({ isOverdue }) => isOverdue)).toEqual([true, false, false]);
    // Planned without a date: last in Upcoming, so planning a task never hides it (ADR-032).
    expect(await listIds(owner, `?view=upcoming&projectId=${projectId}`)).toEqual([later, undated]);
    expect(await listIds(owner, `?view=inbox&projectId=${projectId}`)).not.toContain(undated);
  });

  it("filters by priority and rejects an unknown view", async () => {
    const high = await createTaskId(owner, { title: "Urgent-ish", priority: "high" });
    const low = await createTaskId(owner, { title: "Someday", priority: "low" });
    const ids = await listIds(owner, "?view=inbox&priority=high");
    expect(ids).toContain(high);
    expect(ids).not.toContain(low);
    expect((await api.listRaw(owner, "?view=everything")).status).toBe(400);
  });

  it("completes a task with a time, lists it in Completed, and clears the time when reopened", async () => {
    const id = await createTaskId(owner, { title: "Finish me", dueDate: day(-1) });
    expect((await patchTask(owner, id, { status: "in_progress", version: 1 })).status).toBe(200);
    expect(await listIds(owner, "?view=in_progress")).toContain(id);
    expect((await patchTask(owner, id, { status: "completed", version: 2 })).status).toBe(200);
    const { completedAt, isOverdue } = (await taskDetail(owner, id)).task;
    expect(completedAt).not.toBeNull();
    expect(isOverdue).toBe(false);
    expect(await listIds(owner, "?view=completed")).toContain(id);
    expect(await listIds(owner, "?view=today")).not.toContain(id);
    await patchTask(owner, id, { status: "planned", version: 3 });
    expect((await taskDetail(owner, id)).task).toMatchObject({
      completedAt: null,
      isOverdue: true,
    });
  });
});

describe("editing tasks", () => {
  it("edits with the version it read, refuses a stale one and skips edits that change nothing", async () => {
    const id = await createTaskId(owner, { title: "Versioned task" });
    const edit = { title: "Renamed task", priority: "high", status: "planned", version: 1 };
    expect((await patchTask(owner, id, edit)).status).toBe(200);
    const stale = await patchTask(owner, id, { title: "Lost update", version: 1 });
    expect(stale).toMatchObject({ status: 409, json: { error: { code: "version_conflict" } } });
    expect((await patchTask(owner, id, { title: "Renamed task", version: 2 })).status).toBe(200);
    const { task, events } = await taskDetail(owner, id);
    expect(task).toMatchObject({ version: 2, title: "Renamed task", priority: "high" });
    expect(events.map(({ summary }) => summary)).toEqual([
      "Updated title, priority.",
      "Status changed from inbox to planned.",
      "Task created.",
    ]);
  });

  it("refuses dates that end up out of order and a project the owner does not have", async () => {
    const id = await createTaskId(owner, { title: "Dated", dueDate: day(2) });
    expect((await patchTask(owner, id, { scheduledOn: day(5), version: 1 })).status).toBe(400);
    const theirs = await createProjectId(stranger, "Not yours");
    expect((await patchTask(owner, id, { projectId: theirs, version: 1 })).status).toBe(400);
  });

  it("deletes a task, and deleting its project only unlinks it", async () => {
    const projectId = await createProjectId(owner, "Short lived");
    const id = await createTaskId(owner, { title: "Outlives project", projectId });
    expect((await api.deleteProject(owner, projectId)).status).toBe(200);
    expect((await taskDetail(owner, id)).task).toMatchObject({
      projectId: null,
      projectName: null,
    });
    expect((await api.deleteTask(owner, id)).status).toBe(200);
    expect(await taskStatus(owner, id)).toBe(404);
    expect((await api.deleteTask(owner, id)).status).toBe(404);
  });
});

describe("subtasks", () => {
  it("takes the parent's project, follows it when it moves and goes when the parent is deleted", async () => {
    const first = await createProjectId(owner, "Sub one");
    const second = await createProjectId(owner, "Sub two");
    const parent = await createTaskId(owner, { title: "Parent", projectId: first });
    const child = await createTaskId(owner, {
      title: "Child",
      parentId: parent,
      projectId: second,
    });
    const { subtasks, task } = await taskDetail(owner, parent);
    expect(subtasks.map(({ id, projectId }) => ({ id, projectId }))).toEqual([
      { id: child, projectId: first },
    ]);
    expect(task.subtasks).toEqual({ total: 1, completed: 0 });
    expect(await eventKinds(parent)).toContain("subtask_added");
    expect(await listIds(owner, "?view=inbox")).not.toContain(child);
    expect((await patchTask(owner, child, { projectId: second, version: 1 })).status).toBe(400);
    await patchTask(owner, parent, { projectId: second, version: 1 });
    expect((await taskDetail(owner, child)).task.projectId).toBe(second);
    const grandchild = await createTask(owner, { title: "Too deep", parentId: child });
    expect(grandchild.status).toBe(400);
    await api.deleteTask(owner, parent);
    expect(await taskStatus(owner, child)).toBe(404);
  });

  it("puts a subtask created while its parent moves into the parent's new project", async () => {
    const first = await createProjectId(owner, "Race from");
    const second = await createProjectId(owner, "Race to");
    const parent = await createTaskId(owner, { title: "Moving parent", projectId: first });
    let child: Promise<string> | undefined;
    await withOwner(sql, owner, async (tx) => {
      await tx`select id from tasks where id = ${parent} for update`;
      await tx`update tasks set project_id = ${second} where id = ${parent}`;
      await tx`update tasks set project_id = ${second} where parent_id = ${parent}`;
      child = createTaskId(owner, { title: "Born mid-move", parentId: parent });
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    const id = await child;
    expect(id).toBeDefined();
    expect((await taskDetail(owner, id ?? "")).task.projectId).toBe(second);
  });
});

describe("another owner", () => {
  it("cannot see, edit, delete or nest under the owner's tasks", async () => {
    const id = await createTaskId(owner, { title: "Private task" });
    expect(await taskStatus(stranger, id)).toBe(404);
    expect((await patchTask(stranger, id, { title: "Mine now", version: 1 })).status).toBe(404);
    expect((await api.deleteTask(stranger, id)).status).toBe(404);
    expect(await listIds(stranger, "?view=inbox")).not.toContain(id);
    expect((await createTask(stranger, { title: "Nested", parentId: id })).status).toBe(400);
    expect((await api.addComment(stranger, { id, body: { body: "Hi" } })).status).toBe(404);
    expect((await taskDetail(owner, id)).task.title).toBe("Private task");
  });
});
