/**
 * Daily retention clean-up (task 9.8, B3; architecture 03 section 5; ADR-161). Real Postgres, run as
 * the app role under row-level security. Synthetic rows only, aged by setting their times.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { pruneOperationalData } from "@/server/platform/db/retention";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);
const days = (count: number) => `${count} days`;

async function seed(user: string): Promise<void> {
  await as(user, async (tx) => {
    await tx`
      insert into idempotency_keys (user_id, key, request_hash, expires_at) values
        (${user}, 'expired', 'h', now() - interval '1 hour'),
        (${user}, 'live', 'h', now() + interval '1 hour')`;
    const record = (status: string, age: string, name: string) => tx`
      insert into workflow_records (id, user_id, kind, subject_id, status, finished_at, input)
      values (${uuidv7()}, ${user}, 'memory_extraction', ${uuidv7()}, ${status},
        case when ${status} = 'queued' then null else now() - ${age}::interval end,
        ${tx.json({ name })})`;
    await record("succeeded", days(31), "old-done");
    await record("succeeded", days(29), "recent-done");
    await record("dead", days(31), "dead-kept");
    await record("dead", days(91), "old-dead");
    await record("queued", days(0), "queued");
  });
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9621"],
    [other, "9622"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("retention clean-up", () => {
  it("removes only rows past their retention, for every owner", async () => {
    await seed(owner);
    await seed(other);
    const bucket = `retention-test:${uuidv7()}`;
    await sql`insert into rate_limit_buckets (bucket, window_start, count) values
      (${bucket}, now() - interval '2 days', 3), (${bucket}, now(), 1)`;

    const summary = await pruneOperationalData(sql, new Date());
    expect(summary).toMatchObject({ idempotencyKeys: 2, workflowRecords: 4 });
    expect(summary.rateLimitWindows).toBeGreaterThanOrEqual(1);

    const windows = await sql`select count from rate_limit_buckets where bucket = ${bucket}`;
    expect(windows).toEqual([{ count: 1 }]);
    const keys = await as(owner, (tx) => tx`select key from idempotency_keys order by key`);
    expect(keys).toEqual([{ key: "live" }]);
    const records = await as(
      owner,
      (tx) => tx<{ name: string }[]>`select input->>'name' as name from workflow_records`,
    );
    expect(records.map(({ name }) => name).sort()).toEqual(["dead-kept", "queued", "recent-done"]);

    // A second pass finds nothing more.
    expect(await pruneOperationalData(sql, new Date())).toMatchObject({
      idempotencyKeys: 0,
      workflowRecords: 0,
    });
  });
});
