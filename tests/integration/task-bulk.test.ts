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

const { bulkTasks, createProjectId, createTaskId, day, patchTask, taskDetail, taskStatus } = api;
const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const stranger = uuidv7();
const make = (title: string, extra: Record<string, unknown> = {}) =>
  createTaskId(owner, { title, ...extra });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9721"],
    [stranger, "9722"],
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

describe("bulk task changes", () => {
  it("sets the status of every selected task with an event and a new version each", async () => {
    const ids = [await make("Bulk one"), await make("Bulk two"), await make("Bulk three")];
    const result = await bulkTasks(owner, { ids, change: { kind: "status", status: "completed" } });
    expect(result).toEqual({ status: 200, json: { count: 3 } });
    for (const id of ids) {
      const { task, events } = await taskDetail(owner, id);
      expect(task).toMatchObject({ status: "completed", version: 2 });
      expect(task.completedAt).not.toBeNull();
      expect(events.map(({ kind }) => kind)).toContain("status_changed");
    }
  });

  it("sets and clears the due date, and moves tasks with their subtasks to a project", async () => {
    const parent = await make("Bulk parent");
    const child = await make("Bulk child", { parentId: parent });
    const other = await make("Bulk other");
    const due = day(3);
    await bulkTasks(owner, { ids: [parent, other], change: { kind: "due_date", dueDate: due } });
    expect((await taskDetail(owner, other)).task.dueDate).toBe(due);
    await bulkTasks(owner, { ids: [other], change: { kind: "due_date", dueDate: null } });
    expect((await taskDetail(owner, other)).task.dueDate).toBeNull();
    const projectId = await createProjectId(owner, "Bulk garden");
    const moved = await bulkTasks(owner, {
      ids: [parent, other],
      change: { kind: "project", projectId },
    });
    expect(moved).toEqual({ status: 200, json: { count: 2 } });
    expect((await taskDetail(owner, child)).task.projectId).toBe(projectId);
    expect((await taskDetail(owner, other)).task.projectName).toBe("Bulk garden");
  });

  it("changes nothing when one task refuses the change", async () => {
    const early = await make("Starts later", { scheduledOn: day(5), dueDate: day(6) });
    const fine = await make("No dates");
    const result = await bulkTasks(owner, {
      ids: [fine, early],
      change: { kind: "due_date", dueDate: day(1) },
    });
    expect(result.status).toBe(400);
    expect((await taskDetail(owner, fine)).task).toMatchObject({ dueDate: null, version: 1 });
  });

  it("refuses moving a subtask on its own and an unknown project", async () => {
    const parent = await make("Has a child");
    const child = await make("The child", { parentId: parent });
    const projectId = await createProjectId(owner, "Bulk elsewhere");
    expect(
      (await bulkTasks(owner, { ids: [child], change: { kind: "project", projectId } })).status,
    ).toBe(400);
    expect(
      (await bulkTasks(owner, { ids: [parent], change: { kind: "project", projectId: uuidv7() } }))
        .status,
    ).toBe(400);
  });

  it("deletes the selected tasks, and a repeated delete skips those already gone", async () => {
    const ids = [await make("Delete me"), await make("Delete me too")];
    expect(await bulkTasks(owner, { ids, change: { kind: "delete" } })).toEqual({
      status: 200,
      json: { count: 2 },
    });
    for (const id of ids) expect(await taskStatus(owner, id)).toBe(404);
    expect(await bulkTasks(owner, { ids, change: { kind: "delete" } })).toEqual({
      status: 200,
      json: { count: 0 },
    });
  });
});

describe("bulk task change safety", () => {
  it("validates the body: no ids, repeated ids, too many ids, unknown change", async () => {
    const id = await make("Valid body");
    const status = async (body: unknown) => (await bulkTasks(owner, body)).status;
    expect(await status({ ids: [], change: { kind: "delete" } })).toBe(400);
    expect(await status({ ids: [id, id], change: { kind: "delete" } })).toBe(400);
    const many = Array.from({ length: 201 }, () => uuidv7());
    expect(await status({ ids: many, change: { kind: "delete" } })).toBe(400);
    expect(await status({ ids: [id], change: { kind: "rename", title: "x" } })).toBe(400);
    expect(await status({ ids: [id], change: { kind: "status", status: "done" } })).toBe(400);
    expect((await taskDetail(owner, id)).task.version).toBe(1);
  });

  it("never touches another owner's tasks", async () => {
    const mine = await make("Only mine");
    const edit = await bulkTasks(stranger, {
      ids: [mine],
      change: { kind: "status", status: "completed" },
    });
    expect(edit.status).toBe(404);
    expect(await bulkTasks(stranger, { ids: [mine], change: { kind: "delete" } })).toEqual({
      status: 200,
      json: { count: 0 },
    });
    expect((await taskDetail(owner, mine)).task).toMatchObject({ status: "inbox", version: 1 });
  });

  it("applies two overlapping bulk changes one after the other without a deadlock", async () => {
    const ids = await Promise.all(["Race A", "Race B", "Race C", "Race D"].map((t) => make(t)));
    const reversed = [...ids].reverse();
    const results = await Promise.all([
      bulkTasks(owner, { ids, change: { kind: "status", status: "planned" } }),
      bulkTasks(owner, { ids: reversed, change: { kind: "status", status: "in_progress" } }),
    ]);
    expect(results.map(({ status }) => status)).toEqual([200, 200]);
    const statuses = new Set(
      await Promise.all(ids.map(async (id) => (await taskDetail(owner, id)).task.status)),
    );
    expect(statuses.size).toBe(1);
    expect(await patchTask(owner, ids[0] ?? "", { title: "Still editable", version: 3 })).toEqual({
      status: 200,
      json: { status: "updated", version: 4 },
    });
  });

  it("refuses a cross-origin bulk change", async () => {
    const id = await make("Cross origin");
    const request = new Request(`${api.APP_URL}/api/v1/tasks/bulk`, {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify({ ids: [id], change: { kind: "delete" } }),
    });
    const { route } = await import("@/server/platform/http/handler");
    const { bulkTasksResponse } = await import("@/server/modules/tasks/endpoints");
    const response = await route((r) => bulkTasksResponse({ request: r, userId: owner }))(request);
    expect(response.status).toBe(403);
    expect(await taskStatus(owner, id)).toBe(200);
  });
});
