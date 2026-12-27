import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attentionCountsSchema } from "@/contracts/attention";
import { attentionCounts } from "@/server/modules/notifications/attention";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9401"],
    [stranger, "9402"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
});
beforeEach(async () => {
  for (const id of [owner, stranger]) {
    await withOwner(sql, id, async (tx) => {
      await tx`delete from notifications`;
      await tx`delete from approval_requests`;
      await tx`delete from agent_runs`;
      await tx`delete from memories`;
      await tx`delete from tasks`;
    });
  }
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

const countsOf = (userId: string) =>
  withOwner(sql, userId, (tx) => attentionCounts(tx, new Date()));

/** One of each kind that counts, plus one of each kind that must not. */
async function seedEverything(userId: string): Promise<void> {
  await withOwner(sql, userId, async (tx) => {
    const task = (status: string, dueIn: number | null, parent: string | null = null) => {
      const id = uuidv7();
      return tx<{ id: string }[]>`
        insert into tasks (id, user_id, title, status, due_date, parent_id, completed_at)
        values (${id}, ${userId}, 'Synthetic task', ${status},
          case when ${dueIn}::int is null then null else current_date + ${dueIn}::int end,
          ${parent}, case when ${status} = 'completed' then now() end)
        returning id`;
    };
    const [overdue] = await task("planned", -2);
    await task("in_progress", 0);
    await task("planned", 3);
    await task("planned", null);
    await task("completed", 0);
    await task("planned", 0, overdue?.id ?? null); // a subtask counts with its parent only
    for (const status of ["candidate", "candidate", "active", "rejected"]) {
      await tx`insert into memories (id, user_id, content, memory_type, trust, status)
        values (${uuidv7()}, ${userId}, 'Synthetic memory', 'semantic', 'inferred', ${status})`;
    }
    const run = uuidv7();
    await tx`insert into agent_runs (id, user_id, status) values (${run}, ${userId}, 'failed')`;
    await tx`insert into agent_runs (id, user_id, status, created_at)
      values (${uuidv7()}, ${userId}, 'failed', now() - interval '25 hours')`;
    await tx`insert into agent_runs (id, user_id, status) values (${uuidv7()}, ${userId}, 'completed')`;
    // Working: queued and running. Waiting for an approval or for quota is not working.
    for (const status of [
      "queued",
      "running",
      "awaiting_approval",
      "awaiting_quota",
      "cancelled",
    ]) {
      await tx`insert into agent_runs (id, user_id, status) values (${uuidv7()}, ${userId}, ${status})`;
    }
    for (const [status, expiresIn] of [
      ["pending", "10 minutes"],
      ["pending", "-1 minutes"],
      ["approved", "10 minutes"],
    ] as const) {
      await tx`
        insert into approval_requests (id, user_id, run_id, tool_id, target, input, action_hash, risk, status, expires_at)
        values (${uuidv7()}, ${userId}, ${run}, 'email.send', 'Synthetic', '{}', '\\x01', 'high', ${status},
          now() + ${expiresIn}::interval)`;
    }
    for (const status of ["unread", "read"]) {
      await tx`
        insert into notifications (id, user_id, type, priority, title, reason, link, dedupe_key, status)
        values (${uuidv7()}, ${userId}, 'automation_paused', 'high', 'Synthetic', 'Synthetic reason',
          '/automations', ${uuidv7()}, ${status})`;
    }
  });
}

describe("attention counts", () => {
  it("are all zero for an owner with nothing waiting", async () => {
    expect(await countsOf(owner)).toEqual({
      tasksDueToday: 0,
      memoriesToReview: 0,
      failedRuns: 0,
      pendingApprovals: 0,
      unreadNotifications: 0,
      workingRuns: 0,
    });
  });

  it("count only what the badge's screen shows, and only the owner's own", async () => {
    await seedEverything(owner);
    const counts = await countsOf(owner);
    expect(attentionCountsSchema.parse(counts)).toEqual({
      tasksDueToday: 2,
      memoriesToReview: 2,
      failedRuns: 1,
      pendingApprovals: 1,
      unreadNotifications: 1,
      workingRuns: 2,
    });
    expect(Object.values(await countsOf(stranger))).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
