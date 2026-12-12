/**
 * Waking background work and dispatcher lanes (ADR-055, task 4.7 findings 3 and 5): a wake that
 * arrives while an attempt is still running must not be lost when that attempt ends as a long wait,
 * and each lane takes only its own kinds. Real Postgres.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dispatchDue,
  enqueueWorkflow,
  wakeWorkflow,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const HOUR_MS = 60 * 60 * 1000;

async function queue(kind: "agent_run" | "memory_extraction" = "agent_run"): Promise<string> {
  const subjectId = uuidv7();
  await as((tx) => enqueueWorkflow(tx, { userId: owner, kind, subjectId, input: {} }));
  return subjectId;
}

const wake = (subjectId: string) => as((tx) => wakeWorkflow(tx, { kind: "agent_run", subjectId }));

async function isDueNow(subjectId: string): Promise<boolean> {
  const [row] = await as(
    (tx) => tx<{ is_due: boolean; is_wake_requested: boolean }[]>`
      select next_attempt_at <= now() as is_due, is_wake_requested
      from workflow_records where subject_id = ${subjectId}`,
  );
  const { is_due: isDue, is_wake_requested: isWakeRequested } = row ?? {
    is_due: false,
    is_wake_requested: true,
  };
  expect(isWakeRequested).toBe(false);
  return isDue;
}

const idle: WorkflowHandler = () => Promise.resolve();
const run = (agentRun: WorkflowHandler) =>
  dispatchDue(sql, {
    handlers: {
      memory_extraction: idle,
      document_indexing: idle,
      automation_run: idle,
      notification_delivery: idle,
      agent_run: agentRun,
      research_run: idle,
      briefing: idle,
      shopping_run: idle,
      price_check: idle,
      suggestion_scan: idle,
      evaluation_run: idle,
      conversation_summary: idle,
    },
    maxBatches: 1,
  });

/** An attempt that ends as an hour-long wait; `during` runs while it still holds the lease. */
const waitingAttempt =
  (during: () => Promise<unknown>): WorkflowHandler =>
  async ({ resumeAt }) => {
    await during();
    resumeAt(new Date(Date.now() + HOUR_MS));
  };

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9951', 'sim')`);
});
beforeEach(async () => {
  await as((tx) => tx`delete from workflow_records`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("waking background work", () => {
  it("keeps a wait when nothing woke the work", async () => {
    const subjectId = await queue();
    const { waiting } = await run(waitingAttempt(() => Promise.resolve()));
    expect(waiting).toBe(1);
    expect(await isDueNow(subjectId)).toBe(false);
  });

  it("makes waiting work due at once", async () => {
    const subjectId = await queue();
    await run(waitingAttempt(() => Promise.resolve()));
    expect(await wake(subjectId)).toBe(true);
    expect(await isDueNow(subjectId)).toBe(true);
  });

  it("does not lose a wake that arrives while the attempt is still running", async () => {
    const subjectId = await queue();
    const { waiting } = await run(waitingAttempt(() => wake(subjectId)));
    expect(waiting).toBe(1);
    expect(await isDueNow(subjectId)).toBe(true);

    // The flag is spent: the next attempt's wait stands.
    await run(waitingAttempt(() => Promise.resolve()));
    expect(await isDueNow(subjectId)).toBe(false);
  });

  it("wakes nothing that has finished", async () => {
    const subjectId = await queue();
    await run(idle);
    expect(await wake(subjectId)).toBe(false);
  });
});

describe("dispatcher lanes", () => {
  it("runs only the lane's kinds, and the other lane takes the rest", async () => {
    await queue("agent_run");
    await queue("memory_extraction");
    const seen: string[] = [];
    const record =
      (kind: string): WorkflowHandler =>
      () => {
        seen.push(kind);
        return Promise.resolve();
      };
    const handlers = {
      memory_extraction: record("memory_extraction"),
      document_indexing: idle,
      automation_run: idle,
      notification_delivery: idle,
      agent_run: record("agent_run"),
      research_run: record("research_run"),
      briefing: record("briefing"),
      shopping_run: record("shopping_run"),
      price_check: record("price_check"),
      suggestion_scan: record("suggestion_scan"),
      evaluation_run: record("evaluation_run"),
      conversation_summary: record("conversation_summary"),
    };
    const agents = { kinds: ["agent_run"], isExcept: false } as const;
    expect(await dispatchDue(sql, { handlers, lane: agents })).toMatchObject({ succeeded: 1 });
    expect(seen).toEqual(["agent_run"]);
    const rest = { kinds: ["agent_run"], isExcept: true } as const;
    expect(await dispatchDue(sql, { handlers, lane: rest })).toMatchObject({ succeeded: 1 });
    expect(seen).toEqual(["agent_run", "memory_extraction"]);
  });
});
