import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createAutomation,
  getAutomation,
  setAutomationStatus,
} from "@/server/modules/automations/manage";
import { nextBriefingAt, runOccurrence } from "@/server/modules/automations/service";
import { latestOf, type BriefingReaders } from "@/server/modules/briefings/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { runAutomationAction } from "@/workflows/automation-run";
import { createBriefingHandler } from "@/workflows/briefing";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);

const noReaders: BriefingReaders = {
  events: () => Promise.reject(new Error("not connected")),
  needsReply: () => Promise.reject(new Error("not connected")),
};
const handler = createBriefingHandler((userId) => ({
  ...{ db: sql, userId, now: () => new Date(), readers: noReaders },
}));
const job = (input: unknown) => ({
  userId: owner,
  input,
  renewLease: () => Promise.resolve(true),
  resumeAt: () => undefined,
});

async function runOnce(kind: "daily" | "weekly"): Promise<string> {
  const id = await as((tx) =>
    createAutomation(tx, {
      userId: owner,
      body: {
        name: kind === "daily" ? "Morning briefing" : "Friday review",
        trigger: { type: "schedule", schedule: { frequency: "daily", time: "07:30" } },
        action: { type: "briefing", kind },
        permissions: ["read_mail", "read_calendar"],
      },
    }),
  );
  const runId = uuidv7();
  await as(
    (tx) => tx`
      insert into automation_runs (id, user_id, automation_id, reason, scheduled_for)
      values (${runId}, ${owner}, ${id}, 'manual', now())`,
  );
  const outcome = await as((tx) =>
    runOccurrence(tx, { userId: owner, runId, runAction: runAutomationAction }),
  );
  expect(outcome).toBe("completed");
  return runId;
}

const queuedFor = (runId: string) =>
  as(
    (tx) => tx<{ input: Record<string, string> }[]>`
      select input from workflow_records where kind = 'briefing' and subject_id = ${runId}`,
  );

const readyNotifications = () =>
  as(
    (tx) => tx<{ title: string; link: string }[]>`
      select title, link from notifications where type = 'briefing_ready' order by created_at`,
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9801', 'sim')`);
});
afterAll(async () => {
  await sql.end();
});

describe("briefing automations", () => {
  it("describes the action and expects no model tokens", async () => {
    const id = await as((tx) =>
      createAutomation(tx, {
        userId: owner,
        body: {
          name: "Weekly review",
          trigger: {
            type: "schedule",
            schedule: { frequency: "weekly", time: "17:00", days: [5] },
          },
          action: { type: "briefing", kind: "weekly" },
          permissions: ["read_mail", "read_calendar"],
        },
      }),
    );
    const { actionPreview, estimate } = await as((tx) =>
      getAutomation(tx, { id, now: new Date() }),
    );
    expect(actionPreview).toBe("Prepares your weekly review on Home and tells you it is ready.");
    expect(estimate.modelTokensPerRun).toBe(0);
  });

  it("queues the briefing as its own work, which stores it and notifies once", async () => {
    const runId = await runOnce("daily");
    const [queued, ...others] = await queuedFor(runId);
    expect(others).toHaveLength(0);
    expect(queued?.input).toEqual({ kind: "daily", runId });

    await handler(job(queued?.input));
    // A retried attempt replaces the same day's briefing and does not notify again.
    await handler(job(queued?.input));
    const briefing = await as((tx) => latestOf(tx, "daily"));
    expect(briefing?.content.unavailable.map(({ source }) => source)).toContain("calendar");
    const stored = await as(
      (tx) => tx<{ count: number }[]>`
        select count(*)::int as count from briefings where kind = 'daily'`,
    );
    expect(stored[0]?.count).toBe(1);
    expect(await readyNotifications()).toEqual([
      { title: "Your daily briefing is ready", link: "/" },
    ]);
  });

  it("prepares a weekly review that links to the review on Home", async () => {
    const runId = await runOnce("weekly");
    const [queued] = await queuedFor(runId);
    await handler(job(queued?.input));
    expect(await as((tx) => latestOf(tx, "weekly"))).not.toBeNull();
    expect(await readyNotifications()).toContainEqual({
      title: "Your weekly review is ready",
      link: "/?briefing=weekly",
    });
  });

  it("refuses work whose input is not a briefing", async () => {
    await expect(handler(job({ kind: "monthly", runId: uuidv7() }))).rejects.toThrow(
      "invalid_input",
    );
  });
});

describe("briefing work that fails (AUT-5, B4)", () => {
  const failing = createBriefingHandler((userId) => ({
    ...{ db: sql, userId, readers: noReaders },
    now: () => {
      throw new Error("clock unavailable");
    },
  }));
  const automationOf = async (runId: string) => {
    const [row] = await as(
      (tx) => tx<{ automation_id: string; status: string; outcome_code: string | null }[]>`
        select automation_id, status, outcome_code from automation_runs where id = ${runId}`,
    );
    const [definition] = await as(
      (tx) => tx<{ status: string; consecutive_failures: number }[]>`
        select status, consecutive_failures from automation_definitions
        where id = ${row?.automation_id ?? ""}`,
    );
    return { run: row, definition };
  };
  const pausedNotes = () =>
    as(
      (tx) => tx<{ count: number }[]>`
        select count(*)::int as count from notifications where type = 'automation_paused'`,
    );

  it("counts only a last failed attempt, once per run, and pauses after three runs in a row", async () => {
    const first = await runOnce("daily");
    const [queued] = await queuedFor(first);
    // An attempt that will be retried is not a failure of the run yet.
    await expect(failing(job(queued?.input))).rejects.toThrow("clock unavailable");
    expect((await automationOf(first)).definition?.consecutive_failures).toBe(0);

    const last = { ...job(queued?.input), isLastAttempt: true };
    await expect(failing(last)).rejects.toThrow("clock unavailable");
    await expect(failing(last)).rejects.toThrow("clock unavailable");
    const { run, definition } = await automationOf(first);
    expect(run).toMatchObject({ status: "failed", outcome_code: "work_failed" });
    expect(definition?.consecutive_failures).toBe(1);

    // The next runs of the same automation fail too: the third failure in a row pauses it.
    const automationId = run?.automation_id ?? "";
    const before = (await pausedNotes())[0]?.count ?? 0;
    for (let index = 0; index < 2; index += 1) {
      const runId = uuidv7();
      await as(
        (tx) => tx`
          insert into automation_runs (id, user_id, automation_id, reason, scheduled_for)
          values (${runId}, ${owner}, ${automationId}, 'manual', now())`,
      );
      await as((tx) => runOccurrence(tx, { userId: owner, runId, runAction: runAutomationAction }));
      const [work] = await queuedFor(runId);
      await expect(failing({ ...job(work?.input), isLastAttempt: true })).rejects.toThrow();
    }
    const paused = await automationOf(first);
    expect(paused.definition).toEqual({ status: "paused", consecutive_failures: 3 });
    expect((await pausedNotes())[0]?.count).toBe(before + 1);
  });

  it("a briefing that succeeds ends the automation's run of failures", async () => {
    const runId = await runOnce("daily");
    const [queued] = await queuedFor(runId);
    await expect(failing({ ...job(queued?.input), isLastAttempt: true })).rejects.toThrow();
    expect((await automationOf(runId)).definition?.consecutive_failures).toBe(1);
    // A retry from the dead-letter list that succeeds clears the count.
    await handler(job(queued?.input));
    expect((await automationOf(runId)).definition?.consecutive_failures).toBe(0);
  });
});

describe("next scheduled briefing", () => {
  it("names the next scheduled briefing from active briefing automations only", async () => {
    const other = uuidv7();
    const asOther = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, other, work);
    await asOther(
      (tx) => tx`insert into users (id, github_id, login) values (${other}, '9802', 'sim2')`,
    );
    const now = new Date("2026-12-07T09:00:00Z");
    const next = (kind: "daily" | "weekly") => asOther((tx) => nextBriefingAt(tx, { kind, now }));
    const add = (name: string, time: string, kind: "daily" | "weekly") =>
      asOther((tx) =>
        createAutomation(tx, {
          userId: other,
          body: {
            name,
            trigger: { type: "schedule", schedule: { frequency: "daily", time } },
            action: { type: "briefing", kind },
            permissions: ["read_mail", "read_calendar"],
          },
        }),
      );
    const activate = (id: string) =>
      asOther((tx) => setAutomationStatus(tx, { userId: other, id, status: "active" }));

    expect(await next("daily")).toBeNull();
    // A draft promises nothing; a weekly review does not count for the daily card.
    await add("Draft briefing", "06:00", "daily");
    await activate(await add("Review", "05:00", "weekly"));
    expect(await next("daily")).toBeNull();
    await activate(await add("Late briefing", "11:00", "daily"));
    await activate(await add("Early briefing", "07:30", "daily"));
    expect((await next("daily"))?.toISOString()).toBe("2026-12-07T11:00:00.000Z");
    expect((await next("weekly"))?.toISOString()).toBe("2026-12-08T05:00:00.000Z");
    // The first owner has only drafts, and never sees the second owner's automations.
    expect(await as((tx) => nextBriefingAt(tx, { kind: "daily", now }))).toBeNull();
  });
});
