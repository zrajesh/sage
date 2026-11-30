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

const { addComment, addDependency, createTaskId, patchTask, removeDependency, taskDetail } = api;
const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const stranger = uuidv7();
const make = (title: string) => createTaskId(owner, { title });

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

describe("dependencies", () => {
  it("adds a dependency once, counts it while open and records it on both sides", async () => {
    const draft = await make("Draft the post");
    const publish = await make("Publish the post");
    expect(await addDependency(owner, publish, draft)).toMatchObject({ status: 201 });
    expect(await addDependency(owner, publish, draft)).toMatchObject({
      status: 200,
      json: { status: "unchanged" },
    });
    const { task, dependsOn, events } = await taskDetail(owner, publish);
    expect(task.openDependencies).toBe(1);
    expect(dependsOn.map(({ id }) => id)).toEqual([draft]);
    expect(events.map(({ summary }) => summary)).toContain('Now waits for "Draft the post".');
    expect((await taskDetail(owner, draft)).blocks.map(({ id }) => id)).toEqual([publish]);
    await patchTask(owner, draft, { status: "completed", version: 1 });
    expect((await taskDetail(owner, publish)).task.openDependencies).toBe(0);
  });

  it("rejects a task depending on itself and any link that closes a loop", async () => {
    const [a, b, c] = [await make("Loop A"), await make("Loop B"), await make("Loop C")];
    const self = await addDependency(owner, a, a);
    expect(self).toMatchObject({ status: 409, json: { error: { code: "dependency_cycle" } } });
    await addDependency(owner, b, a);
    await addDependency(owner, c, b);
    const loop = await addDependency(owner, a, c);
    expect(loop).toMatchObject({ status: 409, json: { error: { code: "dependency_cycle" } } });
    expect((await taskDetail(owner, a)).dependsOn).toEqual([]);
  });

  it("lets only one of two opposite links made at the same time succeed", async () => {
    for (let round = 0; round < 5; round += 1) {
      const [x, y] = [await make(`Race X${round}`), await make(`Race Y${round}`)];
      const results = await Promise.all([addDependency(owner, x, y), addDependency(owner, y, x)]);
      expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    }
  });

  it("removes a dependency with an event and answers 404 for one that does not exist", async () => {
    const first = await make("First step");
    const second = await make("Second step");
    await addDependency(owner, second, first);
    expect((await removeDependency(owner, second, first)).status).toBe(200);
    expect((await removeDependency(owner, second, first)).status).toBe(404);
    const { dependsOn, events } = await taskDetail(owner, second);
    expect(dependsOn).toEqual([]);
    expect(events[0]?.kind).toBe("dependency_removed");
  });

  it("never links to or from another owner's task", async () => {
    const mine = await make("Mine");
    const theirs = await createTaskId(stranger, { title: "Theirs" });
    expect((await addDependency(owner, mine, theirs)).status).toBe(400);
    expect((await addDependency(stranger, mine, theirs)).status).toBe(404);
    expect((await addDependency(owner, mine, "not-a-uuid")).status).toBe(400);
  });
});

describe("comments", () => {
  it("adds a comment once per Idempotency-Key and shows it with an event", async () => {
    const id = await make("Discuss");
    const key = uuidv7();
    const first = await addComment(owner, { id, body: { body: "Ask about the budget" }, key });
    expect(first.status).toBe(201);
    expect(await addComment(owner, { id, body: { body: "Ask about the budget" }, key })).toEqual(
      first,
    );
    expect((await addComment(owner, { id, body: { body: " " } })).status).toBe(400);
    const { comments, events } = await taskDetail(owner, id);
    expect(comments.map(({ body }) => body)).toEqual(["Ask about the budget"]);
    expect(events.map(({ kind }) => kind)).toEqual(["comment_added", "task_created"]);
  });
});
