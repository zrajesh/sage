import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAutomation, getAutomation } from "@/server/modules/automations/manage";
import { runOccurrence } from "@/server/modules/automations/service";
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
