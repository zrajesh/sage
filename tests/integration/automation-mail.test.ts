/**
 * Important mail triggers (AUT-1, ADR-117): the reconciler reads important mail for owners who
 * follow it and queues one run an hour for mail that arrived after the automation was switched on.
 * Real Postgres; the mailbox is a stub reader handing in arrival instants only.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AutomationTrigger } from "@/contracts/automations";
import type { MailArrivals } from "@/server/modules/automations/mail-arrivals";
import type { MailReader } from "@/server/modules/automations/mail-reader";
import {
  createAutomation,
  getAutomation,
  setAutomationStatus,
} from "@/server/modules/automations/manage";
import { reconcileAll } from "@/server/modules/automations/reconcile";
import { runOccurrence } from "@/server/modules/automations/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { runAutomationAction } from "@/workflows/automation-run";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const other = uuidv7();
const MAIL: AutomationTrigger = { type: "event", event: "important_mail" };
const ACTIVATED = new Date("2026-06-10T08:00:00Z");
const NOW = new Date("2026-06-10T12:00:00Z");
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

async function addAutomation(user: string, trigger: AutomationTrigger): Promise<string> {
  const id = await as(user, (tx) =>
    createAutomation(tx, {
      userId: user,
      body: {
        name: "Look at important mail",
        trigger,
        action: { type: "create_task", title: `Synthetic reply ${uuidv7()}` },
        permissions: ["read_mail", "create_tasks"],
      },
    }),
  );
  await as(user, (tx) => setAutomationStatus(tx, { userId: user, id, status: "active" }));
  await as(user, (tx) => tx`update automation_definitions set updated_at = ${ACTIVATED}`);
  return id;
}

const runsOf = (user: string, id: string) =>
  as(
    user,
    (tx) => tx<{ id: string; scheduled_for: Date; status: string }[]>`
      select id, scheduled_for, status from automation_runs
      where automation_id = ${id} order by scheduled_for`,
  );

/** A mailbox per owner; records who was read. */
function readerOf(mailboxes: Map<string, MailArrivals>): { read: MailReader; readFor: string[] } {
  const readFor: string[] = [];
  const read: MailReader = (userId) => {
    readFor.push(userId);
    return Promise.resolve(mailboxes.get(userId) ?? []);
  };
  return { read, readFor };
}

const at = (iso: string) => new Date(iso);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, gid] of [
    [owner, "9841"],
    [other, "9842"],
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
  for (const user of [owner, other]) {
    await as(user, (tx) => tx`delete from users where id = ${user}`);
  }
  await sql.end();
});

describe("important mail triggers (ADR-117)", () => {
  it("queues one run an hour for mail after activation, for that owner only, and runs it", async () => {
    const id = await addAutomation(owner, MAIL);
    const strangers = await addAutomation(other, MAIL);
    const { read } = readerOf(
      new Map([
        [
          owner,
          [
            at("2026-06-10T07:30:00Z"),
            at("2026-06-10T09:05:00Z"),
            at("2026-06-10T09:40:00Z"),
            at("2026-06-10T11:10:00Z"),
          ],
        ],
      ]),
    );

    await reconcileAll(sql, { now: NOW, readMail: read });
    await reconcileAll(sql, { now: new Date(NOW.getTime() + 60_000), readMail: read });

    const runs = await runsOf(owner, id);
    expect(runs.map((run) => run.scheduled_for.toISOString())).toEqual([
      "2026-06-10T09:00:00.000Z",
      "2026-06-10T11:00:00.000Z",
    ]);
    expect(await runsOf(other, strangers)).toEqual([]);

    const [first] = runs;
    const result = await as(owner, (tx) =>
      runOccurrence(tx, { userId: owner, runId: first?.id ?? "", runAction: runAutomationAction }),
    );
    expect(result).toBe("completed");
  });

  it("reads only the mailboxes of owners who follow mail, and queues nothing when unread or paused", async () => {
    const schedule = await addAutomation(other, {
      type: "schedule",
      schedule: { frequency: "daily", time: "08:00" },
    });
    const id = await addAutomation(owner, MAIL);
    const { read: readUnread, readFor: unreadFor } = readerOf(new Map([[owner, "unavailable"]]));
    await reconcileAll(sql, { now: NOW, readMail: readUnread });
    expect(unreadFor).toContain(owner);
    expect(unreadFor).not.toContain(other);
    expect(await runsOf(owner, id)).toEqual([]);
    expect(schedule).toBeTypeOf("string");

    await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "paused" }));
    const { read: readPaused, readFor: pausedFor } = readerOf(
      new Map([[owner, [at("2026-06-10T09:05:00Z")]]]),
    );
    await reconcileAll(sql, { now: NOW, readMail: readPaused });
    expect(pausedFor).not.toContain(owner);
    expect(await runsOf(owner, id)).toEqual([]);
  });

  it("estimates from the hours with important mail, scaled to 30 days", async () => {
    const id = await addAutomation(owner, MAIL);
    const mail = [
      at("2026-06-01T09:05:00Z"),
      at("2026-06-01T09:50:00Z"),
      at("2026-06-03T15:00:00Z"),
      at("2026-06-08T10:00:00Z"),
    ];
    const read = (arrivals?: MailArrivals) =>
      as(owner, (tx) =>
        getAutomation(tx, { id, now: NOW, ...(arrivals === undefined ? {} : { mail: arrivals }) }),
      );
    const { estimate, nextRuns, schedulePreview } = await read(mail);
    // 3 hours in 14 days is about 7 in 30.
    expect(estimate.runsPerMonth).toBe(7);
    expect(nextRuns).toEqual([]);
    expect(schedulePreview).toMatch(/^When a message from a person arrives/);
    expect((await read("unavailable")).estimate.runsPerMonth).toBe(720);
    expect((await read()).estimate.runsPerMonth).toBe(720);
  });
});
