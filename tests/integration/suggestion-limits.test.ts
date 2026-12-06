import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runScan, type ScanDeps } from "@/server/modules/suggestions/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

// Detector reads are capped (B4 of the phase 7 audit): a cap must neither hide a finding behind
// others nor resolve a suggestion the read did not reach.

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const DAY_MS = 86_400_000;

const deps = (): ScanDeps => ({
  ...{ db: sql, userId: owner, now: () => new Date() },
  needsReply: () => Promise.reject(new Error("not called")),
});

const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const isoDay = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

async function seedProject(input: { name: string; idleDays: number }) {
  const { name, idleDays } = input;
  await as(
    (tx) => tx`
      insert into projects (id, user_id, name, status, last_activity_at)
      values (${uuidv7()}, ${owner}, ${name}, 'active', ${daysAgo(idleDays)})`,
  );
}

async function seedTask(input: { title: string; due: number }) {
  const { title, due } = input;
  await as(
    (tx) => tx`
      insert into tasks (id, user_id, title, status, due_date)
      values (${uuidv7()}, ${owner}, ${title}, 'planned', ${isoDay(due)})`,
  );
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9971', 'sim')`);
});

beforeEach(async () => {
  for (const table of ["suggestions", "projects", "tasks"]) {
    await as((tx) => tx`delete from ${tx(table)}`);
  }
});

afterAll(async () => {
  await sql.end();
});

async function seedOverdueTasks(count: number, fromDaysAgo: number) {
  await as(
    (tx) => tx`
      insert into tasks (id, user_id, title, status, due_date)
      select gen_random_uuid(), ${owner}, 'Backlog ' || n, 'planned',
        current_date - (${fromDaysAgo} + n)
      from generate_series(1, ${count}) as n`,
  );
}

async function seedIdleProjects(count: number, idleDays: number, prefix: string) {
  await as(
    (tx) => tx`
      insert into projects (id, user_id, name, status, last_activity_at)
      select gen_random_uuid(), ${owner}, ${prefix} || ' ' || n, 'active', ${daysAgo(idleDays)}
      from generate_series(1, ${count}) as n`,
  );
}

async function statusOf(title: string): Promise<string | undefined> {
  const rows = await as(
    (tx) => tx<{ status: string }[]>`select status from suggestions where title like ${title}`,
  );
  return rows[0]?.status;
}

describe("suggestion read limits", () => {
  it("finds an upcoming deadline behind a long overdue backlog and resolves nothing it did not read", async () => {
    await seedTask({ title: "Ancient", due: -400 });
    await runScan(deps());
    expect(await statusOf('"Ancient"%')).toBe("open");

    await seedOverdueTasks(60, 5);
    await seedTask({ title: "Call the plumber", due: 1 });
    const summary = await runScan(deps());

    expect(await statusOf('"Call the plumber" is due tomorrow')).toBe("open");
    // "Ancient" is past the overdue read's limit; it is not done, so it must stay open.
    expect(await statusOf('"Ancient"%')).toBe("open");
    expect(summary.resolved).toBe(0);
  });

  it("reads the least recently active projects first and resolves none when the read is capped", async () => {
    await seedProject({ name: "Garden shed", idleDays: 20 });
    await runScan(deps());
    expect(await statusOf('"Garden shed"%')).toBe("open");

    // 200 more recently active projects: a most-recent-first read would miss "Garden shed".
    await seedIdleProjects(200, 1, "Busy");
    await runScan(deps());
    expect(await statusOf('"Garden shed"%')).toBe("open");

    // 200 even older idle projects fill the read, so "Garden shed" is not read and not resolved.
    await seedIdleProjects(200, 30, "Idle");
    const summary = await runScan(deps());
    expect(await statusOf('"Idle 1" %')).toBe("open");
    expect(await statusOf('"Garden shed"%')).toBe("open");
    expect(summary.resolved).toBe(0);
  });
});
