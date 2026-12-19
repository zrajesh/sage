import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { projectOverviewListSchema } from "@/contracts/projects";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const APP_URL = "http://localhost:3000";
vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", APP_URL);
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");

const endpoints = await import("@/server/modules/projects/endpoints");
const { projectTaskReader: taskReader } = await import("@/server/modules/tasks/service");
const { route } = await import("@/server/platform/http/handler");
const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

function post(url: string, body: unknown): Request {
  const headers = new Headers({
    origin: APP_URL,
    "content-type": "application/json",
    "idempotency-key": uuidv7(),
  });
  return new Request(`${APP_URL}${url}`, { method: "POST", headers, body: JSON.stringify(body) });
}

const created = z.object({ id: z.uuid() });

async function createProject(body: unknown, userId = owner): Promise<string> {
  const response = await route((request) => endpoints.createProjectResponse({ request, userId }))(
    post("/api/v1/projects", body),
  );
  return created.parse(await response.json()).id;
}

async function addMilestone(projectId: string, body: unknown): Promise<void> {
  await route((request) => endpoints.addMilestoneResponse({ request, userId: owner, projectId }))(
    post(`/api/v1/projects/${projectId}/milestones`, body),
  );
}

async function overview(userId: string) {
  const response = await route((request) =>
    endpoints.projectOverviewResponse({ request, userId, tasks: taskReader }),
  )(new Request(`${APP_URL}/api/v1/projects/overview`));
  expect(response.status).toBe(200);
  return projectOverviewListSchema.parse(await response.json());
}

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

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

describe("project overview for Home", () => {
  it("lists active projects worst health first, each with its next action and source", async () => {
    const healthy = await createProject({ name: "Healthy", objective: "Ship it" });
    await addMilestone(healthy, { title: "Beta", dueDate: day(30) });
    const late = await createProject({ name: "Late", objective: "Catch up" });
    await addMilestone(late, { title: "Launch", dueDate: day(-2) });
    const paused = await createProject({ name: "Paused" });
    await withOwner(
      sql,
      owner,
      (tx) => tx`update projects set status = 'paused' where id = ${paused}`,
    );

    const { items, total } = await overview(owner);
    expect(total).toBe(2);
    expect(items.map(({ name }) => name)).toEqual(["Late", "Healthy"]);
    const [first, second] = items;
    const { health, nextAction } = first ?? {};
    expect(health?.level).toBe("off_track");
    expect(nextAction).toMatchObject({
      text: `Finish or reschedule "Launch": it was due ${day(-2)}.`,
      source: { kind: "milestone" },
    });
    expect(second?.nextAction.text).toBe(`Work on "Beta", due ${day(30)}.`);
  });

  it("shows at most five projects but counts them all, and nothing to another owner", async () => {
    for (const name of ["A", "B", "C", "D"]) {
      await createProject({ name: `Extra ${name}` });
    }
    const { items, total } = await overview(owner);
    expect(items).toHaveLength(5);
    expect(total).toBe(6);
    expect(await overview(stranger)).toEqual({ items: [], total: 0 });
  });
});

describe("project health from tasks", () => {
  it("counts task work as activity and a blocked task as a risk", async () => {
    const userId = stranger;
    const id = await createProject({ name: "Busy" }, userId);
    const taskId = uuidv7();
    await withOwner(sql, userId, async (tx) => {
      await tx`update projects set last_activity_at = now() - interval '30 days' where id = ${id}`;
      await tx`insert into tasks (id, user_id, project_id, title, updated_at)
        values (${taskId}, ${userId}, ${id}, 'Draft the spec', now() - interval '2 days')`;
    });
    const [busy] = (await overview(userId)).items;
    const { health, lastActivityAt } = busy ?? {};
    expect(health?.level).toBe("on_track");
    expect(Date.now() - Date.parse(lastActivityAt ?? "")).toBeLessThan(3 * 86_400_000);
    await withOwner(
      sql,
      userId,
      (tx) => tx`update tasks set status = 'blocked' where id = ${taskId}`,
    );
    const [blocked] = (await overview(userId)).items;
    expect(blocked?.health).toEqual({
      level: "at_risk",
      reasons: ['Task "Draft the spec" is blocked.'],
    });
    await withOwner(sql, userId, (tx) => tx`delete from projects where id = ${id}`);
  });

  it("names a high-priority task waiting for a low-priority one as a priority conflict", async () => {
    const userId = stranger;
    const id = await createProject({ name: "Launch" }, userId);
    const [urgent, minor, done, elsewhere] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
    const otherProject = await createProject({ name: "Other" }, userId);
    await withOwner(sql, userId, async (tx) => {
      await tx`insert into tasks (id, user_id, project_id, title, priority, status) values
        (${urgent}, ${userId}, ${id}, 'Ship the release', 'high', 'planned'),
        (${minor}, ${userId}, ${id}, 'Polish the icons', 'low', 'inbox'),
        (${elsewhere}, ${userId}, ${otherProject}, 'Other low task', 'low', 'inbox')`;
      await tx`insert into tasks (id, user_id, project_id, title, priority, status, completed_at)
        values (${done}, ${userId}, ${id}, 'Old chore', 'low', 'completed', now())`;
      await tx`insert into task_dependencies (user_id, task_id, depends_on_id) values
        (${userId}, ${urgent}, ${minor}),
        (${userId}, ${urgent}, ${done}),
        (${userId}, ${urgent}, ${elsewhere})`;
    });
    const health = async () =>
      (await overview(userId)).items.find(({ name }) => name === "Launch")?.health;
    expect(await health()).toEqual({
      level: "at_risk",
      reasons: [
        'High-priority task "Ship the release" waits for low-priority task "Polish the icons".',
      ],
    });
    await withOwner(
      sql,
      userId,
      (tx) => tx`update tasks set priority = 'medium' where id = ${minor}`,
    );
    expect(await health()).toEqual({ level: "on_track", reasons: [] });
    await withOwner(
      sql,
      userId,
      (tx) => tx`delete from projects where id in (${id}, ${otherProject})`,
    );
  });
});
