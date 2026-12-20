import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  consumeApproval,
  decideApproval,
  expireApprovals,
  listPendingApprovals,
  requestApproval,
} from "@/server/modules/approvals/service";
import { actionHash } from "@/server/platform/crypto/action-hash";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const stranger = uuidv7();
const runId = uuidv7();
const now = new Date("2026-03-10T08:00:00Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

const action = {
  toolId: "email.send",
  toolVersion: 1,
  input: { to: "a@example.test", body: "hi" },
};
const { toolId, input } = action;
const hash = actionHash(action);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "8001"],
    [stranger, "8002"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into agent_runs (id, user_id) values (${runId}, ${owner})`,
  );
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

async function createRequest(): Promise<string> {
  return await withOwner(sql, owner, (tx) =>
    requestApproval(
      tx,
      {
        userId: owner,
        runId,
        toolId,
        target: "a@example.test",
        input,
        actionHash: hash,
        risk: "sensitive",
      },
      now,
    ),
  );
}
const decide = (id: string, decision: "approved" | "rejected", at = now) =>
  withOwner(sql, owner, (tx) => decideApproval(tx, { id, decision, now: at }));
const consume = (at = now, candidate = hash, as = owner) =>
  withOwner(sql, as, (tx) => consumeApproval(tx, { runId, actionHash: candidate, now: at }));

describe("approvals", () => {
  it("lists pending requests for the owner only", async () => {
    await createRequest();
    expect(
      (await withOwner(sql, owner, (tx) => listPendingApprovals(tx, now))).length,
    ).toBeGreaterThan(0);
    expect(await withOwner(sql, stranger, (tx) => listPendingApprovals(tx, now))).toEqual([]);
  });

  it("does not consume a request that was never approved", async () => {
    await createRequest();
    expect(await consume()).toBe(false);
  });

  it("consumes an approved request exactly once", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await decide(id, "approved");
    expect(await consume()).toBe(true);
    expect(await consume()).toBe(false);
  });

  it("rejects an altered action even when an approval exists", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await decide(id, "approved");
    const altered = actionHash({ ...action, input: { to: "evil@example.test", body: "hi" } });
    expect(await consume(now, altered)).toBe(false);
    expect(await consume()).toBe(true);
  });

  it("does not consume an expired approval", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await decide(id, "approved");
    expect(await consume(later(16))).toBe(false);
  });

  it("does not consume a rejected request", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await decide(id, "rejected");
    expect(await consume()).toBe(false);
  });

  it("cannot be consumed or decided by another owner", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await decide(id, "approved");
    expect(await consume(now, hash, stranger)).toBe(false);
    await expect(
      withOwner(sql, stranger, (tx) => decideApproval(tx, { id, decision: "rejected", now })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("cannot approve after expiry or decide twice", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await expect(decide(id, "approved", later(16))).rejects.toMatchObject({ status: 404 });
    const second = await createRequest();
    await decide(second, "rejected");
    await expect(decide(second, "approved")).rejects.toMatchObject({ status: 404 });
  });

  it("lets only one of many concurrent consumers win", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await decide(id, "approved");
    const results = await Promise.all(Array.from({ length: 10 }, () => consume()));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("marks overdue requests as expired", async () => {
    await sql`truncate approval_requests`;
    await createRequest();
    expect(await withOwner(sql, owner, (tx) => expireApprovals(tx, later(20)))).toBe(1);
  });
});

describe("approval use window (B5)", () => {
  it("keeps an approval given just before expiry usable for the use window (B5)", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await decide(id, "approved", later(14));
    expect(await withOwner(sql, owner, (tx) => expireApprovals(tx, later(20)))).toBe(0);
    expect(await consume(later(28))).toBe(true);
  });

  it("still ends an approval's use window", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await decide(id, "approved", later(14));
    expect(await consume(later(30))).toBe(false);
  });

  it("does not move a rejected request's expiry", async () => {
    await sql`truncate approval_requests`;
    const id = await createRequest();
    await decide(id, "rejected", later(14));
    expect(await withOwner(sql, owner, (tx) => expireApprovals(tx, later(20)))).toBe(0);
    const rows = await withOwner(
      sql,
      owner,
      (tx) => tx<{ expires_at: Date }[]>`select expires_at from approval_requests where id = ${id}`,
    );
    expect(rows[0]?.expires_at).toEqual(later(15));
  });
});

describe("approval requesters", () => {
  it("names who asked: the run, or the chat its run answers in (TOOL-4)", async () => {
    await sql`truncate approval_requests`;
    await createRequest();
    const chatId = uuidv7();
    const chatRunId = uuidv7();
    await withOwner(sql, owner, async (tx) => {
      await tx`insert into conversations (id, user_id, title) values (${chatId}, ${owner}, 'Trip plans')`;
      await tx`insert into agent_runs (id, user_id, conversation_id) values (${chatRunId}, ${owner}, ${chatId})`;
      await requestApproval(
        tx,
        {
          userId: owner,
          runId: chatRunId,
          toolId,
          target: "x",
          input,
          actionHash: hash,
          risk: "high",
        },
        later(1),
      );
    });
    const pending = await withOwner(sql, owner, (tx) => listPendingApprovals(tx, later(2)));
    expect(pending.map(({ requester }) => requester)).toEqual([
      { kind: "run", runId },
      { kind: "chat", conversationId: chatId, title: "Trip plans" },
    ]);
  });
});
