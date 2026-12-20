import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backoffSeconds,
  dispatchDue,
  enqueueWorkflow,
  listDeadLetters,
  PermanentWorkflowError,
  retryDeadLetter,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { RateLimitError } from "@/server/platform/errors";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { extractMemories } from "@/workflows/memory-extraction";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const JOB_CONTROLS = { renewLease: () => Promise.resolve(true), resumeAt: () => undefined };

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

type Row = { status: string; attempts: number; last_error_code: string | null };

async function stateOf(user: string, subjectId: string): Promise<Row | undefined> {
  const rows = await as(
    user,
    (tx) => tx<Row[]>`
      select status, attempts, last_error_code from workflow_records where subject_id = ${subjectId}`,
  );
  return rows[0];
}

async function queue(user: string, maxAttempts = 3): Promise<string> {
  const subjectId = uuidv7();
  await as(user, (tx) =>
    enqueueWorkflow(tx, {
      userId: user,
      kind: "memory_extraction",
      subjectId,
      input: { messageId: subjectId },
      maxAttempts,
    }),
  );
  return subjectId;
}

/** Makes queued work due now, standing in for the passing of its back-off delay. */
async function makeDue(user: string): Promise<void> {
  await as(
    user,
    (tx) => tx`update workflow_records set next_attempt_at = now() - interval '1 second'`,
  );
}

const run = (handler: WorkflowHandler) =>
  dispatchDue(sql, {
    handlers: {
      memory_extraction: handler,
      document_indexing: handler,
      automation_run: handler,
      notification_delivery: handler,
      agent_run: handler,
      research_run: handler,
      briefing: handler,
      shopping_run: handler,
      price_check: handler,
      suggestion_scan: handler,
      evaluation_run: handler,
      conversation_summary: handler,
    },
  });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9501"],
    [other, "9502"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
beforeEach(async () => {
  for (const user of [owner, other]) {
    await as(user, (tx) => tx`delete from workflow_records`);
  }
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("background work queue", () => {
  it("queues work once per subject and runs it once", async () => {
    const subjectId = await queue(owner);
    const again = await as(owner, (tx) =>
      enqueueWorkflow(tx, {
        userId: owner,
        kind: "memory_extraction",
        subjectId,
        input: {},
      }),
    );
    expect(again).toBe(false);
    const seen: unknown[] = [];
    const summary = await run(({ input, userId }) => {
      seen.push({ input, userId });
      return Promise.resolve();
    });
    expect(summary.succeeded).toBe(1);
    expect(seen).toEqual([{ input: { messageId: subjectId }, userId: owner }]);
    expect(await stateOf(owner, subjectId)).toMatchObject({ status: "succeeded", attempts: 1 });
    expect((await run(() => Promise.resolve())).succeeded).toBe(0);
  });

  it("drops queued work when the transaction that caused it rolls back", async () => {
    const subjectId = uuidv7();
    await expect(
      as(owner, async (tx) => {
        await enqueueWorkflow(tx, {
          userId: owner,
          kind: "memory_extraction",
          subjectId,
          input: {},
        });
        throw new Error("change failed");
      }),
    ).rejects.toThrow("change failed");
    expect(await stateOf(owner, subjectId)).toBeUndefined();
  });

  it("retries a failing attempt after a back-off, then succeeds", async () => {
    const subjectId = await queue(owner);
    let calls = 0;
    const flaky: WorkflowHandler = () => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error("model timeout")) : Promise.resolve();
    };
    expect((await run(flaky)).retrying).toBe(1);
    expect(await stateOf(owner, subjectId)).toMatchObject({
      status: "queued",
      attempts: 1,
      last_error_code: "handler_failed",
    });
    expect((await run(flaky)).succeeded).toBe(0);
    await makeDue(owner);
    expect((await run(flaky)).succeeded).toBe(1);
    expect(await stateOf(owner, subjectId)).toMatchObject({ status: "succeeded", attempts: 2 });
  });

  it("moves work to the dead-letter list when retries run out, and retries it on request", async () => {
    const subjectId = await queue(owner, 2);
    const failing: WorkflowHandler = () => Promise.reject(new Error("still failing"));
    await run(failing);
    await makeDue(owner);
    expect((await run(failing)).dead).toBe(1);
    const dead = await as(owner, (tx) => listDeadLetters(tx));
    expect(dead).toHaveLength(1);
    expect(dead[0]).toMatchObject({ errorCode: "retries_exhausted", attempts: 2 });
    expect(await as(other, (tx) => listDeadLetters(tx))).toEqual([]);

    const id = dead[0]?.id ?? "";
    await expect(as(other, (tx) => retryDeadLetter(tx, { id }))).rejects.toMatchObject({
      status: 404,
    });
    await as(owner, (tx) => retryDeadLetter(tx, { id }));
    await expect(as(owner, (tx) => retryDeadLetter(tx, { id }))).rejects.toMatchObject({
      status: 404,
    });
    expect((await run(() => Promise.resolve())).succeeded).toBe(1);
    expect(await stateOf(owner, subjectId)).toMatchObject({ status: "succeeded", attempts: 1 });
  });
});

describe("failure handling", () => {
  it("backs off from 30 seconds, doubling, up to an hour", () => {
    expect([1, 2, 3, 8, 20].map(backoffSeconds)).toEqual([30, 60, 120, 3600, 3600]);
  });

  it("does not retry a permanent failure", async () => {
    const subjectId = await queue(owner);
    const summary = await run(() => Promise.reject(new PermanentWorkflowError("invalid_input")));
    expect(summary.dead).toBe(1);
    expect(await stateOf(owner, subjectId)).toMatchObject({
      status: "dead",
      attempts: 1,
      last_error_code: "invalid_input",
    });
  });
});

describe("leases, concurrency and isolation", () => {
  it("picks up work whose worker stopped once its lease lapses, without running finished work", async () => {
    const stuck = await queue(owner, 2);
    const done = await queue(owner);
    await as(owner, (tx) =>
      Promise.all([
        tx`update workflow_records set status = 'running', attempts = 1,
             lease_until = now() - interval '1 second' where subject_id = ${stuck}`,
        tx`update workflow_records set status = 'succeeded', attempts = 1
             where subject_id = ${done}`,
      ]),
    );
    const ran: unknown[] = [];
    await run(({ input }) => {
      ran.push(input);
      return Promise.resolve();
    });
    expect(ran).toEqual([{ messageId: stuck }]);
    expect(await stateOf(owner, stuck)).toMatchObject({ status: "succeeded", attempts: 2 });
  });

  it("buries work whose last allowed attempt stopped mid-run", async () => {
    const subjectId = await queue(owner, 1);
    await as(
      owner,
      (tx) => tx`update workflow_records set status = 'running', attempts = 1,
             lease_until = now() - interval '1 second' where subject_id = ${subjectId}`,
    );
    expect((await run(() => Promise.resolve())).dead).toBe(1);
    expect(await stateOf(owner, subjectId)).toMatchObject({
      status: "dead",
      last_error_code: "lease_expired",
    });
  });

  it("never leaves running work to a second dispatcher at the same time", async () => {
    const subjects = await Promise.all([1, 2, 3, 4, 5].map(() => queue(owner)));
    await queue(other);
    const counts = new Map<string, number>();
    const handler: WorkflowHandler = async ({ input }) => {
      const key = JSON.stringify(input);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    await Promise.all([run(handler), run(handler), run(handler)]);
    expect(counts.size).toBe(subjects.length + 1);
    expect([...counts.values()].every((count) => count === 1)).toBe(true);
  });

  it("keeps each owner's records invisible to the other and to a connection with no owner", async () => {
    await queue(owner);
    expect(await as(other, (tx) => tx`select id from workflow_records`)).toHaveLength(0);
    expect(await sql`select id from workflow_records`).toHaveLength(0);
    await expect(
      as(other, (tx) =>
        enqueueWorkflow(tx, {
          userId: owner,
          kind: "memory_extraction",
          subjectId: uuidv7(),
          input: {},
        }),
      ),
    ).rejects.toThrow();
  });
});

describe("memory extraction workflow", () => {
  it("refuses input that is not a pair of ids, for good", async () => {
    await expect(
      extractMemories({ ...JOB_CONTROLS, userId: owner, input: { text: "hi" } }),
    ).rejects.toBeInstanceOf(PermanentWorkflowError);
  });

  it("finishes quietly when the message is gone", async () => {
    const input = { conversationId: uuidv7(), messageId: uuidv7() };
    await expect(
      extractMemories({ ...JOB_CONTROLS, userId: owner, input }),
    ).resolves.toBeUndefined();
  });
});

describe("workflow rate limits", () => {
  it("does not try a rate-limited attempt again before the limit resets", async () => {
    const subjectId = await queue(owner);
    const limited: WorkflowHandler = () =>
      Promise.reject(new RateLimitError("synthetic limit", 2 * 60 * 60));
    expect((await run(limited)).retrying).toBe(1);
    expect(await stateOf(owner, subjectId)).toMatchObject({
      status: "queued",
      attempts: 1,
      last_error_code: "rate_limited",
    });
    const [record] = await as(
      owner,
      (tx) => tx<{ wait: number }[]>`
        select extract(epoch from next_attempt_at - now())::int as wait from workflow_records
        where subject_id = ${subjectId}`,
    );
    // Two hours, not the 30-second back-off.
    expect(record?.wait).toBeGreaterThan(2 * 60 * 60 - 60);
    expect(record?.wait).toBeLessThanOrEqual(2 * 60 * 60);
  });
});
