import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventTrigger } from "@/contracts/automations";
import {
  createAutomation,
  getAutomation,
  setAutomationStatus,
} from "@/server/modules/automations/manage";
import type { MeetingReader } from "@/server/modules/automations/meeting-reader";
import type { MeetingStarts } from "@/server/modules/automations/meetings";
import { runMeetingStarts } from "@/server/modules/automations/meeting-runs";
import { reconcileAll } from "@/server/modules/automations/reconcile";
import { planOwner, runOccurrence } from "@/server/modules/automations/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { runAutomationAction } from "@/workflows/automation-run";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const other = uuidv7();
const NOW = new Date("2026-06-10T08:00:00Z");
const at = (iso: string) => new Date(iso);
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

async function addAutomation(
  user: string,
  trigger: EventTrigger,
  status: "active" | "draft" = "active",
): Promise<string> {
  const id = await as(user, (tx) =>
    createAutomation(tx, {
      userId: user,
      body: {
        name: "Meeting prep",
        trigger,
        action: { type: "create_task", title: `Synthetic prep ${uuidv7()}` },
        permissions: ["read_calendar", "create_tasks"],
      },
    }),
  );
  if (status === "active") {
    await as(user, (tx) => setAutomationStatus(tx, { userId: user, id, status: "active" }));
  }
  return id;
}

const meeting = (leadMinutes: number): EventTrigger => ({
  type: "event",
  event: "upcoming_meeting",
  leadMinutes,
});

const runsOf = (user: string, id: string) =>
  as(
    user,
    (tx) => tx<{ id: string; scheduled_for: Date; status: string; outcome_code: string | null }[]>`
      select id, scheduled_for, status, outcome_code from automation_runs
      where automation_id = ${id} order by scheduled_for`,
  );

/** A fake calendar: the owner's meetings, recording who was read and for which window. */
function fakeCalendar(starts: Record<string, MeetingStarts>) {
  const reads: { userId: string; from: Date; to: Date }[] = [];
  const reader: MeetingReader = async (userId, range) => {
    reads.push({ userId, ...range });
    return await Promise.resolve(starts[userId] ?? []);
  };
  return { reader, reads };
}

const wake = (runId: string, meetings?: MeetingStarts) =>
  as(owner, (tx) =>
    runOccurrence(tx, {
      ...{ userId: owner, runId, runAction: runAutomationAction },
      ...(meetings === undefined ? {} : { meetings }),
    }),
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, gid] of [
    [owner, "9821"],
    [other, "9822"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
beforeEach(async () => {
  for (const user of [owner, other]) {
    await as(user, async (tx) => {
      await tx`delete from automation_definitions`;
      await tx`delete from workflow_records`;
    });
  }
});
afterAll(async () => {
  await sql.end();
});

describe("upcoming meeting triggers (ADR-115)", () => {
  it("plans one run per meeting start, a lead time before it, reading only owners who need it", async () => {
    const id = await addAutomation(owner, meeting(15));
    await addAutomation(other, meeting(15), "draft");
    const { reader, reads } = fakeCalendar({
      [owner]: [
        at("2026-06-10T09:00:00Z"),
        at("2026-06-10T09:00:00Z"),
        at("2026-06-10T14:30:00Z"),
        // Its run (the 11th at 10:45) is beyond the 26-hour plan, which ends at 10:00.
        at("2026-06-11T11:00:00Z"),
      ],
    });

    await reconcileAll(sql, { now: NOW, readMeetings: reader });
    await reconcileAll(sql, { now: new Date(NOW.getTime() + 60_000), readMeetings: reader });
    const runs = await runsOf(owner, id);
    expect(runs.map((run) => run.scheduled_for.toISOString())).toEqual([
      "2026-06-10T08:45:00.000Z",
      "2026-06-10T14:15:00.000Z",
    ]);
    expect(reads.some(({ userId }) => userId === other)).toBe(false);
    // The window covers the horizon plus the longest lead time (24 hours).
    const [first] = reads.filter(({ userId }) => userId === owner);
    expect(first?.to.getTime()).toBe(NOW.getTime() + 50 * 3_600_000);
  });

  it("plans nothing when the calendar could not be read, and without a calendar", async () => {
    const id = await addAutomation(owner, meeting(30));
    const { reader } = fakeCalendar({ [owner]: "unavailable" });
    await reconcileAll(sql, { now: NOW, readMeetings: reader });
    await as(owner, (tx) => planOwner(tx, { userId: owner, from: NOW }));
    expect(await runsOf(owner, id)).toEqual([]);
  });
});

describe("waking and estimating meeting runs (ADR-115)", () => {
  it("runs when its meeting still starts then, and skips a moved meeting or an unread calendar", async () => {
    const id = await addAutomation(owner, meeting(10));
    const starts = [
      at("2026-06-10T09:00:00Z"),
      at("2026-06-10T11:00:00Z"),
      at("2026-06-10T13:00:00Z"),
    ];
    const { reader } = fakeCalendar({ [owner]: starts });
    await reconcileAll(sql, { now: NOW, readMeetings: reader });
    const [kept, moved, unread] = await runsOf(owner, id);

    // On waking, the run reads meetings from its own time on.
    const { reader: wokenReader, reads: wokenReads } = fakeCalendar({
      [owner]: [at("2026-06-10T09:00:00Z")],
    });
    const meetings = await runMeetingStarts(sql, {
      userId: owner,
      runId: kept?.id ?? "",
      readMeetings: wokenReader,
    });
    expect(wokenReads[0]?.from.toISOString()).toBe("2026-06-10T08:50:00.000Z");
    expect(await wake(kept?.id ?? "", meetings)).toBe("completed");
    expect(await wake(moved?.id ?? "", [at("2026-06-10T11:30:00Z")])).toBe("skipped");
    expect(await wake(unread?.id ?? "")).toBe("skipped");
    const outcomes = (await runsOf(owner, id)).map(({ status, outcome_code }) => [
      status,
      outcome_code,
    ]);
    expect(outcomes).toEqual([
      ["completed", null],
      ["skipped", "meeting_changed"],
      ["skipped", "calendar_unavailable"],
    ]);
  });

  it("estimates from the next 30 days of meetings, at most one an hour when unread", async () => {
    const id = await addAutomation(owner, meeting(60), "draft");
    const starts = [
      at("2026-06-10T09:00:00Z"),
      at("2026-06-12T09:00:00Z"),
      at("2026-06-20T16:00:00Z"),
    ];
    const { schedulePreview, nextRuns, estimate } = await as(owner, (tx) =>
      getAutomation(tx, { id, now: NOW, meetings: starts }),
    );
    expect(schedulePreview).toBe("1 hour before a meeting on your calendar starts");
    expect(nextRuns).toEqual([
      "2026-06-10T08:00:00.000Z",
      "2026-06-12T08:00:00.000Z",
      "2026-06-20T15:00:00.000Z",
    ]);
    expect(estimate.runsPerMonth).toBe(3);
    const unread = await as(owner, (tx) => getAutomation(tx, { id, now: NOW }));
    expect(unread.estimate.runsPerMonth).toBe(720);
  });

  it("never reads another owner's runs", async () => {
    const id = await addAutomation(owner, meeting(10));
    const { reader } = fakeCalendar({ [owner]: [at("2026-06-10T09:00:00Z")] });
    await reconcileAll(sql, { now: NOW, readMeetings: reader });
    const [run] = await runsOf(owner, id);
    const meetings = await runMeetingStarts(sql, {
      userId: other,
      runId: run?.id ?? "",
      readMeetings: reader,
    });
    expect(meetings).toBeUndefined();
  });
});
