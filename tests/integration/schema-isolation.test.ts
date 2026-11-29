import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { asUser } from "../helpers/db-actor";
import { createTestPool, TEST_DATABASE_URL } from "../helpers/test-db";

const pool = createTestPool();
const alice = uuidv7();
const bob = uuidv7();

async function createUser(id: string, githubId: string): Promise<void> {
  await asUser(pool, id, (client) =>
    client.query("insert into users (id, github_id, login) values ($1, $2, $3)", [
      id,
      githubId,
      `sim-${githubId}`,
    ]),
  );
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await pool.query("truncate users cascade");
  await createUser(alice, "9001");
  await createUser(bob, "9002");
});

afterAll(async () => {
  await pool.query("truncate users cascade");
  await pool.end();
});

describe("row-level security coverage", () => {
  it("is forced on every table with an owner column, with a policy keyed to the owner", async () => {
    const { rows } = await pool.query<{
      name: string;
      enabled: boolean;
      forced: boolean;
      policies: string;
    }>(
      `select c.relname as name, c.relrowsecurity as enabled, c.relforcerowsecurity as forced,
         (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
            and p.qual like '%app.user_id%' and (p.with_check is null or p.with_check like '%app.user_id%')) as policies
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
         and exists (select 1 from information_schema.columns k
                     where k.table_schema = 'public' and k.table_name = c.relname
                       and k.column_name = 'user_id')`,
    );
    expect(rows.length).toBeGreaterThan(15);
    const unsafe = rows.filter(
      ({ enabled, forced, policies }) => !enabled || !forced || Number(policies) === 0,
    );
    expect(unsafe.map(({ name }) => name)).toEqual([]);
  });
});

describe("row-level security", () => {
  it("lets an owner create and read their own conversation", async () => {
    const id = uuidv7();
    await asUser(pool, alice, (client) =>
      client.query("insert into conversations (id, user_id, title) values ($1, $2, 'mine')", [
        id,
        alice,
      ]),
    );
    const { rows } = await asUser(pool, alice, (client) =>
      client.query("select id from conversations"),
    );
    expect(rows.map(({ id: rowId }: { id: string }) => rowId)).toContain(id);
  });

  it("hides one owner's rows from another owner", async () => {
    const { rows } = await asUser(pool, bob, (client) =>
      client.query("select id from conversations"),
    );
    expect(rows).toEqual([]);
  });

  it("shows nothing when no owner is set, even to the table owner role", async () => {
    const { rows } = await asUser(pool, null, (client) =>
      client.query("select id from conversations"),
    );
    expect(rows).toEqual([]);
  });

  it("rejects writing a row that belongs to someone else", async () => {
    await expect(
      asUser(pool, bob, (client) =>
        client.query("insert into conversations (id, user_id, title) values ($1, $2, 'forged')", [
          uuidv7(),
          alice,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("does not let an owner update or delete another owner's row", async () => {
    const update = await asUser(pool, bob, (client) =>
      client.query("update conversations set title = 'hacked'"),
    );
    const remove = await asUser(pool, bob, (client) => client.query("delete from conversations"));
    expect([update.rowCount, remove.rowCount]).toEqual([0, 0]);
  });

  it("lets a user see only their own user row", async () => {
    const { rows } = await asUser(pool, alice, (client) =>
      client.query("select github_id from users"),
    );
    expect(rows).toEqual([{ github_id: "9001" }]);
  });

  it("keeps audit logs append-only", async () => {
    await asUser(pool, alice, (client) =>
      client.query(
        "insert into audit_logs (id, user_id, actor, action) values ($1, $2, 'owner', 'test')",
        [uuidv7(), alice],
      ),
    );
    const update = await asUser(pool, alice, (client) =>
      client.query("update audit_logs set action = 'x'"),
    );
    const remove = await asUser(pool, alice, (client) => client.query("delete from audit_logs"));
    expect([update.rowCount, remove.rowCount]).toEqual([0, 0]);
  });
});

describe("constraints", () => {
  it("rejects an unknown run status", async () => {
    await expect(
      asUser(pool, alice, (client) =>
        client.query("insert into agent_runs (id, user_id, status) values ($1, $2, 'bogus')", [
          uuidv7(),
          alice,
        ]),
      ),
    ).rejects.toThrow(/agent_runs_status_check/);
  });

  it("enforces unique step sequence within a run", async () => {
    const runId = uuidv7();
    await asUser(pool, alice, async (client) => {
      await client.query("insert into agent_runs (id, user_id) values ($1, $2)", [runId, alice]);
      await client.query(
        "insert into agent_steps (id, user_id, run_id, sequence, kind, status) values ($1,$2,$3,1,'model','ok')",
        [uuidv7(), alice, runId],
      );
    });
    await expect(
      asUser(pool, alice, (client) =>
        client.query(
          "insert into agent_steps (id, user_id, run_id, sequence, kind, status) values ($1,$2,$3,1,'model','ok')",
          [uuidv7(), alice, runId],
        ),
      ),
    ).rejects.toThrow(/agent_steps_run_sequence/);
  });

  it("enforces one idempotency record per owner and key", async () => {
    const insert = (client: PoolClient) =>
      client.query(
        "insert into idempotency_keys (user_id, key, request_hash, expires_at) values ($1, 'k1', 'h', now() + interval '1 day')",
        [alice],
      );
    await asUser(pool, alice, insert);
    await expect(asUser(pool, alice, insert)).rejects.toThrow(/duplicate key/);
  });

  it("cascades deletion of a user to everything they own", async () => {
    await pool.query("delete from users where id = $1", [bob]);
    const { rows } = await pool.query(
      "select count(*)::int as count from sessions where user_id = $1",
      [bob],
    );
    expect(rows).toEqual([{ count: 0 }]);
  });
});
