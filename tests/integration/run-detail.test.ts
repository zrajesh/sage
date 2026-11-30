import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listRunApprovals, requestApproval } from "@/server/modules/approvals/service";
import { getRunHeader, requestRunCancel } from "@/server/modules/usage/run-detail";
import { listRunSteps, recordRunSummary } from "@/server/modules/usage/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, github] of [
    [owner, "7101"],
    [stranger, "7102"],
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
  await sql`delete from users where id in (${owner}, ${stranger})`;
  await sql.end();
});

async function recordedReply(): Promise<string> {
  const runId = uuidv7();
  await withOwner(sql, owner, (tx) =>
    recordRunSummary(tx, {
      runId,
      userId: owner,
      conversationId: undefined,
      status: "completed",
      errorCode: null,
      model: { routeKey: "groq-large", tier: "standard", inputTokens: 40, outputTokens: 9 },
      latencyMs: 1500,
      tools: [
        { toolId: "tasks.create", outcome: "succeeded", durationMs: 12 },
        { toolId: "tasks.create", outcome: "refused", durationMs: 0 },
      ],
      isTainted: true,
    }),
  );
  return runId;
}

const EXPECTED_STEPS = [
  {
    sequence: 1,
    kind: "model",
    status: "ok",
    provider: "groq-large",
    toolId: null,
    outcome: null,
    latencyMs: 1500,
  },
  {
    sequence: 2,
    kind: "tool",
    status: "ok",
    provider: null,
    toolId: "tasks.create",
    outcome: "succeeded",
    latencyMs: 12,
  },
  {
    sequence: 3,
    kind: "tool",
    status: "skipped",
    provider: null,
    toolId: "tasks.create",
    outcome: "refused",
    latencyMs: 0,
  },
];

describe("run detail", () => {
  it("records a reply's tool calls as steps after the model step, with outcome and duration", async () => {
    const runId = await recordedReply();
    const { items } = await withOwner(sql, owner, (tx) =>
      listRunSteps(tx, { runId, limit: 10, position: undefined }),
    );
    expect(
      items.map(({ sequence, kind, status, provider, toolId, outcome, latencyMs }) => ({
        sequence,
        kind,
        status,
        provider,
        toolId,
        outcome,
        latencyMs,
      })),
    ).toEqual(EXPECTED_STEPS);
  });

  it("reads the header with duration, token totals, models and the taint flag", async () => {
    const runId = await recordedReply();
    const header = await withOwner(sql, owner, (tx) => getRunHeader(tx, runId));
    const { status, driver, isTainted, durationMs, inputTokens, outputTokens, models } = header;
    expect({ status, driver, isTainted, inputTokens, outputTokens, models }).toEqual({
      status: "completed",
      driver: "stream",
      isTainted: true,
      inputTokens: 40,
      outputTokens: 9,
      models: ["groq-large"],
    });
    expect(durationMs).toBe(1500);
  });

  it("hides another owner's run as not found", async () => {
    const runId = await recordedReply();
    await expect(withOwner(sql, stranger, (tx) => getRunHeader(tx, runId))).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      withOwner(sql, stranger, (tx) => requestRunCancel(tx, runId)),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("run approvals and cancel", () => {
  it("lists the run's approvals and shows an overdue pending one as expired", async () => {
    const runId = await recordedReply();
    const asked = new Date("2026-01-01T10:00:00Z");
    await withOwner(sql, owner, (tx) =>
      requestApproval(
        tx,
        {
          userId: owner,
          runId,
          toolId: "mail.send",
          target: "Synthetic Recipient",
          input: {},
          actionHash: Buffer.from("hash"),
          risk: "external_write",
        },
        asked,
      ),
    );
    const during = await withOwner(sql, owner, (tx) =>
      listRunApprovals(tx, { runId, now: new Date("2026-01-01T10:05:00Z") }),
    );
    expect(during.map(({ toolId, status }) => ({ toolId, status }))).toEqual([
      { toolId: "mail.send", status: "pending" },
    ]);
    const after = await withOwner(sql, owner, (tx) =>
      listRunApprovals(tx, { runId, now: new Date("2026-01-01T11:00:00Z") }),
    );
    expect(after[0]?.status).toBe("expired");
    const foreign = await withOwner(sql, stranger, (tx) =>
      listRunApprovals(tx, { runId, now: asked }),
    );
    expect(foreign).toEqual([]);
  });

  it("marks an unfinished run for cancellation and refuses a finished one", async () => {
    const running = uuidv7();
    await withOwner(
      sql,
      owner,
      (tx) =>
        tx`insert into agent_runs (id, user_id, status) values (${running}, ${owner}, 'running')`,
    );
    await withOwner(sql, owner, (tx) => requestRunCancel(tx, running));
    await withOwner(sql, owner, (tx) => requestRunCancel(tx, running));
    const { isCancelRequested, durationMs } = await withOwner(sql, owner, (tx) =>
      getRunHeader(tx, running),
    );
    expect(isCancelRequested).toBe(true);
    expect(durationMs).toBeNull();
    const finished = await recordedReply();
    await expect(
      withOwner(sql, owner, (tx) => requestRunCancel(tx, finished)),
    ).rejects.toMatchObject({ status: 409, code: "run_finished" });
  });
});
