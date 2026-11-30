import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { statusReportSchema } from "@/contracts/projects";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");

const api = await import("../helpers/tasks-api");
const endpoints = await import("@/server/modules/projects/endpoints");
const { projectTaskReader: tasks } = await import("@/server/modules/tasks/service");
const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();

const report = async (id: string) => {
  const response = await endpoints.statusReportResponse({ userId: owner, id, tasks });
  return statusReportSchema.parse(await response.json());
};

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '9901', 'sim-9901')`,
  );
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("status report", () => {
  it("reports the whole period's activity, beyond the 50 rows the project screen shows", async () => {
    const id = await api.createProjectId(owner, "Busy week");
    await withOwner(sql, owner, async (tx) => {
      for (let n = 0; n < 210; n += 1) {
        await tx`
          insert into project_activities (id, user_id, project_id, kind, summary)
          values (${uuidv7()}, ${owner}, ${id}, 'project_updated', ${`Change ${n}`})`;
      }
    });
    const { sections } = await report(id);
    const activity = sections.find(({ title }) => title === "Recent activity");
    const texts = (activity?.lines ?? []).map(({ text }) => text);
    // 211 rows in the period (210 changes and the creation): 200 listed, then the rest counted.
    expect(texts).toHaveLength(201);
    expect(texts.at(-1)).toBe("11 earlier changes in the period are not listed.");
    expect(texts[0]).toMatch(/^\d{4}-\d{2}-\d{2}: Change \d+$/);
  });

  it("dates the report by the owner's time zone", async () => {
    await withOwner(
      sql,
      owner,
      (tx) =>
        tx`insert into user_profiles (user_id, time_zone) values (${owner}, 'Pacific/Kiritimati')`,
    );
    const id = await api.createProjectId(owner, "Far east");
    const { day } = await report(id);
    const rows = await withOwner(
      sql,
      owner,
      (tx) =>
        tx<
          { today: string }[]
        >`select (now() at time zone 'Pacific/Kiritimati')::date::text as today`,
    );
    expect(day).toBe(rows[0]?.today);
  });
});
