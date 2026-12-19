import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { projectDetailSchema, projectListSchema, statusReportSchema } from "@/contracts/projects";
import type { Tx } from "@/server/platform/db/tx";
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

type Call = { method?: string; body?: unknown; key?: string | null | undefined };

function requestFor(call: Call): Request {
  const { method = "GET", body, key = uuidv7() } = call;
  const headers = new Headers({ origin: APP_URL, "content-type": "application/json" });
  if (key !== null && method === "POST") headers.set("idempotency-key", key);
  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  return new Request(`${APP_URL}/api/v1/projects`, init);
}

/** Runs an endpoint through the real route wrapper, so errors arrive as HTTP responses. */
async function send(
  call: Call,
  handler: (request: Request) => Promise<Response>,
): Promise<{ status: number; json: unknown }> {
  const response = await route(handler)(requestFor(call));
  return { status: response.status, json: await response.json() };
}

const created = z.object({ id: z.uuid() });
const idOf = (result: { json: unknown }) => created.parse(result.json).id;

const create = (userId: string, body: unknown, key?: string | null) =>
  send({ method: "POST", body, key }, (request) =>
    endpoints.createProjectResponse({ request, userId }),
  );
const createId = async (userId: string, body: unknown) => idOf(await create(userId, body));
const getDetail = (userId: string, id: string) =>
  send({}, () => endpoints.getProjectResponse({ userId, id, tasks: taskReader }));
const detailStatus = async (userId: string, id: string) => (await getDetail(userId, id)).status;
const detail = async (userId: string, id: string) =>
  projectDetailSchema.parse((await getDetail(userId, id)).json);
const getReport = (userId: string, id: string) =>
  send({}, () => endpoints.statusReportResponse({ userId, id, tasks: taskReader }));
const healthOf = async (id: string) => (await detail(owner, id)).project.health;
const kinds = (activity: { kind: string }[]) => activity.map(({ kind }) => kind);
const patch = (userId: string, id: string, body: unknown) =>
  send({ method: "PATCH", body }, (request) =>
    endpoints.updateProjectResponse({ request, userId, id }),
  );
const addMilestone = (userId: string, projectId: string, body: unknown) =>
  send({ method: "POST", body }, (request) =>
    endpoints.addMilestoneResponse({ request, userId, projectId }),
  );
const addRisk = (userId: string, projectId: string, body: unknown) =>
  send({ method: "POST", body }, (request) =>
    endpoints.addRiskResponse({ request, userId, projectId }),
  );
const countRows = async (query: (tx: Tx) => Promise<{ count: number }[]>) => {
  const [row] = await withOwner(sql, owner, query);
  return Number(row?.count);
};
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9601"],
    [stranger, "9602"],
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

const listIds = async (userId: string) =>
  projectListSchema
    .parse(
      (
        await send({}, (request) =>
          endpoints.listProjectsResponse({ request, userId, tasks: taskReader }),
        )
      ).json,
    )
    .items.map(({ id }) => id);

describe("creating projects", () => {
  it("creates a project with an activity row and lists it on track at version 1", async () => {
    const created = await create(owner, { name: "Garden shed", objective: "Dry tools" });
    expect(created.status).toBe(201);
    const id = idOf(created);
    const { project, activity } = await detail(owner, id);
    expect(project).toMatchObject({ version: 1, status: "active", objective: "Dry tools" });
    expect(project.health.level).toBe("on_track");
    expect(kinds(activity)).toEqual(["project_created"]);
    expect(await listIds(owner)).toContain(id);
  });

  it("replays a repeated Idempotency-Key, refuses it for other content and requires one", async () => {
    const key = uuidv7();
    const first = await create(owner, { name: "Retry safe" }, key);
    const again = await create(owner, { name: "Retry safe" }, key);
    expect(again).toEqual(first);
    const count = await countRows(
      (tx) => tx`select count(*)::int as count from projects where name = 'Retry safe'`,
    );
    expect(count).toBe(1);
    expect((await create(owner, { name: "Something else" }, key)).status).toBe(409);
    expect((await create(owner, { name: "No key" }, null)).status).toBe(400);
  });

  it("refuses a second project with the same name in any letter case", async () => {
    await create(owner, { name: "Kitchen" });
    const duplicate = await create(owner, { name: "KITCHEN" });
    expect(duplicate).toMatchObject({ status: 409, json: { error: { code: "name_taken" } } });
  });

  it("validates bodies: empty name, unknown priority and dates out of order", async () => {
    expect((await create(owner, { name: " " })).status).toBe(400);
    expect((await create(owner, { name: "P", priority: "urgent" })).status).toBe(400);
    const reversed = { name: "Backwards", startDate: day(5), targetDate: day(1) };
    expect((await create(owner, reversed)).status).toBe(400);
  });

  it("refuses writes from another origin", async () => {
    const request = new Request(`${APP_URL}/api/v1/projects`, {
      method: "POST",
      headers: { origin: "https://evil.test", "idempotency-key": uuidv7() },
      body: JSON.stringify({ name: "Cross site" }),
    });
    const handler = route((incoming) =>
      endpoints.createProjectResponse({ request: incoming, userId: owner }),
    );
    expect((await handler(request)).status).toBe(403);
  });
});

describe("editing projects", () => {
  it("edits with the version it read, refuses a stale version and skips edits that change nothing", async () => {
    const id = await createId(owner, { name: "Versioned" });
    expect((await patch(owner, id, { status: "paused", version: 1 })).status).toBe(200);
    const stale = await patch(owner, id, { name: "Lost update", version: 1 });
    expect(stale).toMatchObject({ status: 409, json: { error: { code: "version_conflict" } } });
    expect((await patch(owner, id, { status: "paused", version: 2 })).status).toBe(200);
    const { project, activity } = await detail(owner, id);
    expect(project).toMatchObject({ version: 2, status: "paused" });
    expect(project.health.level).toBe("inactive");
    expect(kinds(activity)).toEqual(["status_changed", "project_created"]);
    const reversed = { targetDate: day(-400), startDate: day(-300), version: 2 };
    expect((await patch(owner, id, reversed)).status).toBe(400);
  });

  it("calls a project with no activity for 14 days stale", async () => {
    const id = await createId(owner, { name: "Quiet" });
    await withOwner(
      sql,
      owner,
      (tx) =>
        tx`update projects set last_activity_at = now() - interval '20 days' where id = ${id}`,
    );
    expect(await healthOf(id)).toEqual({ level: "stale", reasons: ["No activity for 20 days."] });
  });

  it("deletes a project with its milestones, risks, decisions and activity", async () => {
    const id = await createId(owner, { name: "Gone" });
    await addMilestone(owner, id, { title: "One" });
    await addRisk(owner, id, { title: "Two" });
    const removed = await send({ method: "DELETE" }, (request) =>
      endpoints.deleteProjectResponse({ request, userId: owner, id }),
    );
    expect(removed.status).toBe(200);
    const left = await countRows(
      (tx) => tx`
        select (select count(*) from project_milestones where project_id = ${id})
          + (select count(*) from project_risks where project_id = ${id})
          + (select count(*) from project_activities where project_id = ${id}) as count`,
    );
    expect(left).toBe(0);
    expect(await detailStatus(owner, id)).toBe(404);
  });
});

const completeMilestone = (projectId: string, milestoneId: string) =>
  send({ method: "PATCH", body: { isCompleted: true } }, (request) =>
    endpoints.updateMilestoneResponse({ request, userId: owner, projectId, milestoneId }),
  );

describe("milestones, risks and decisions", () => {
  it("derives health from milestones and records each change as activity", async () => {
    const id = await createId(owner, { name: "Milestones" });
    const soon = idOf(await addMilestone(owner, id, { title: "Draft", dueDate: day(3) }));
    expect((await healthOf(id)).level).toBe("at_risk");
    const late = idOf(await addMilestone(owner, id, { title: "Plan", dueDate: day(-2) }));
    expect(await healthOf(id)).toEqual({
      level: "off_track",
      reasons: [`Milestone "Plan" was due ${day(-2)}.`],
    });
    await completeMilestone(id, soon);
    await completeMilestone(id, late);
    await completeMilestone(id, late);
    const { project, milestones, activity } = await detail(owner, id);
    expect(project).toMatchObject({
      health: { level: "on_track" },
      milestones: { total: 2, completed: 2 },
    });
    expect(milestones.every(({ completedAt }) => completedAt !== null)).toBe(true);
    expect(kinds(activity)).toEqual([
      "milestone_completed",
      "milestone_completed",
      "milestone_added",
      "milestone_added",
      "project_created",
    ]);
  });

  it("treats a severe open risk as at risk until it is closed, and logs decisions", async () => {
    const id = await createId(owner, { name: "Risks" });
    const severe = { title: "Supplier late", likelihood: "high", impact: "high" };
    const riskId = idOf(await addRisk(owner, id, severe));
    expect(await healthOf(id)).toEqual({
      level: "at_risk",
      reasons: ["Open risk: Supplier late."],
    });
    await send({ method: "PATCH", body: { status: "closed" } }, (request) =>
      endpoints.updateRiskResponse({ request, userId: owner, projectId: id, riskId }),
    );
    await send({ method: "POST", body: { decidedOn: day(0), decision: "Use cedar" } }, (request) =>
      endpoints.addDecisionResponse({ request, userId: owner, projectId: id }),
    );
    const { project, decisions, risks, activity } = await detail(owner, id);
    expect(project.health.level).toBe("on_track");
    expect(risks.map(({ status }) => status)).toEqual(["closed"]);
    expect(decisions.map(({ decision }) => decision)).toEqual(["Use cedar"]);
    expect(kinds(activity)).toEqual([
      "decision_recorded",
      "risk_closed",
      "risk_added",
      "project_created",
    ]);
  });
});

describe("isolation", () => {
  it("keeps another owner out of every route, and a milestone out of another project", async () => {
    const id = await createId(owner, { name: "Private" });
    const otherId = await createId(owner, { name: "Other" });
    const milestoneId = idOf(await addMilestone(owner, id, { title: "Mine" }));
    expect(await detailStatus(stranger, id)).toBe(404);
    expect((await patch(stranger, id, { name: "Taken", version: 1 })).status).toBe(404);
    expect((await addMilestone(stranger, id, { title: "Planted" })).status).toBe(404);
    expect((await addRisk(stranger, id, { title: "Planted" })).status).toBe(404);
    const crossProject = await send({ method: "PATCH", body: { title: "Moved" } }, (request) =>
      endpoints.updateMilestoneResponse({
        request,
        userId: owner,
        projectId: otherId,
        milestoneId,
      }),
    );
    expect(crossProject.status).toBe(404);
    const remove = await send({ method: "DELETE" }, (request) =>
      endpoints.deleteProjectResponse({ request, userId: stranger, id }),
    );
    expect(remove.status).toBe(404);
    expect(await listIds(stranger)).toEqual([]);
    expect(await detailStatus(owner, "not-a-uuid")).toBe(404);
  });

  it("refuses a child row that names another owner's project, even with a forged owner id", async () => {
    const id = await createId(owner, { name: "Forged" });
    const forged = withOwner(
      sql,
      stranger,
      (tx) =>
        tx`insert into project_milestones (id, user_id, project_id, title)
          values (${uuidv7()}, ${stranger}, ${id}, 'Forged')`,
    );
    await expect(forged).rejects.toThrow();
  });

  it("reports only the owner's stored records, each with its source, and none for a stranger", async () => {
    const id = await createId(owner, { name: "Report" });
    const empty = statusReportSchema.parse((await getReport(owner, id)).json);
    const lineTexts = empty.sections.flatMap(({ lines }) => lines.map(({ text }) => text));
    expect(lineTexts).toContain("No milestones are set.");
    expect(lineTexts).not.toContain("There was no activity in the last 7 days.");

    await addMilestone(owner, id, { title: "Draft" });
    const report = statusReportSchema.parse((await getReport(owner, id)).json);
    const lines = report.sections.flatMap(({ lines: sectionLines }) => sectionLines);
    const { milestones, activity } = await detail(owner, id);
    const known = new Set([
      id,
      ...milestones.map(({ id: itemId }) => itemId),
      ...activity.map(({ id: itemId }) => itemId),
    ]);
    expect(lines.every(({ source }) => known.has(source.id))).toBe(true);
    expect(lines.map(({ text }) => text)).toContain("Open: Draft.");

    const foreign = await getReport(stranger, id);
    expect(foreign.status).toBe(404);
  });
});
