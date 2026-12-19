import postgres from "postgres";
import * as z from "zod/mini";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAutomation,
  getAutomation,
  listAutomationRuns,
  runStatus,
  startManualRun,
} from "@/server/modules/automations/manage";
import {
  dispatchDue,
  runWorkflowNow,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { runOccurrence } from "@/server/modules/automations/service";
import { runAutomation } from "@/workflows/automation-run";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

const idle: WorkflowHandler = () => Promise.resolve();
const dispatch = () =>
  dispatchDue(sql, {
    handlers: {
      memory_extraction: idle,
      document_indexing: idle,
      automation_run: runAutomation,
      notification_delivery: idle,
      agent_run: idle,
      research_run: idle,
      briefing: idle,
      shopping_run: idle,
      price_check: idle,
      suggestion_scan: idle,
      evaluation_run: idle,
      conversation_summary: idle,
    },
  });

async function draft(title: string): Promise<string> {
  return await as(owner, (tx) =>
    createAutomation(tx, {
      userId: owner,
      body: {
        name: "Synthetic plan",
        trigger: { type: "schedule", schedule: { frequency: "weekdays", time: "08:00" } },
        action: { type: "create_task", title },
        permissions: ["create_tasks"],
      },
    }),
  );
}

/** What the run route does: queue the run, then carry it out in the same request. */
async function runNow(id: string, handler: WorkflowHandler = runAutomation) {
  const runId = await as(owner, (tx) => startManualRun(tx, { userId: owner, id }));
  await runWorkflowNow(sql, { userId: owner, kind: "automation_run", subjectId: runId, handler });
  return { runId, status: await as(owner, (tx) => runStatus(tx, runId)) };
}

const taskCount = async (title: string) => {
  const [row] = await as(
    owner,
    (tx) => tx<{ n: number }[]>`select count(*)::int as n from tasks where title = ${title}`,
  );
  return row?.n ?? 0;
};

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9801"],
    [other, "9802"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
beforeEach(async () => {
  for (const user of [owner, other]) {
    await as(user, (tx) => tx`delete from automation_definitions`);
    await as(user, (tx) => tx`delete from workflow_records`);
  }
});
afterAll(async () => {
  await sql.end();
});

describe("manual automation runs", () => {
  it("runs a draft's action once at once and lists the run as manual", async () => {
    const title = `Synthetic manual ${uuidv7()}`;
    const id = await draft(title);
    const { runId, status } = await runNow(id);
    expect(status).toBe("completed");
    expect(await taskCount(title)).toBe(1);
    const runs = await as(owner, (tx) => listAutomationRuns(tx, id));
    expect(runs).toEqual([
      expect.objectContaining({ id: runId, reason: "manual", status: "completed" }),
    ]);
    expect(runs[0]?.resultId).not.toBeNull();

    // The dispatcher finds nothing left to do, even once the takeover delay has passed.
    await as(owner, (tx) => tx`update workflow_records set next_attempt_at = now()`);
    await dispatch();
    expect(await taskCount(title)).toBe(1);
  });

  it("is carried out by the dispatcher when the asking request stopped first", async () => {
    const title = `Synthetic takeover ${uuidv7()}`;
    const id = await draft(title);
    const runId = await as(owner, (tx) => startManualRun(tx, { userId: owner, id }));
    await dispatch();
    expect(await taskCount(title)).toBe(0);
    await as(owner, (tx) => tx`update workflow_records set next_attempt_at = now()`);
    await dispatch();
    expect(await as(owner, (tx) => runStatus(tx, runId))).toBe("completed");
    expect(await taskCount(title)).toBe(1);
  });

  it("records a failed action and counts it toward the automatic pause", async () => {
    const title = `Synthetic failing ${uuidv7()}`;
    const id = await draft(title);
    const failing: WorkflowHandler = async ({ userId, input }) => {
      const { runId } = z.object({ runId: z.string() }).parse(input);
      await as(userId, (tx) =>
        runOccurrence(tx, {
          userId,
          runId,
          runAction: () => Promise.reject(new Error("synthetic failure")),
        }),
      );
    };
    const { status } = await runNow(id, failing);
    expect(status).toBe("failed");
    expect(await taskCount(title)).toBe(0);
    const detail = await as(owner, (tx) => getAutomation(tx, { id, now: new Date() }));
    expect(detail).toMatchObject({ status: "draft", consecutiveFailures: 1 });
  });

  it("does not run another owner's automation", async () => {
    const id = await draft(`Synthetic private ${uuidv7()}`);
    await expect(as(other, (tx) => startManualRun(tx, { userId: other, id }))).rejects.toThrow();
    const [row] = await as(
      owner,
      (tx) => tx<{ n: number }[]>`select count(*)::int as n from automation_runs`,
    );
    expect(row?.n).toBe(0);
  });
});
