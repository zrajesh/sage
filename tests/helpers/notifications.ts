/**
 * Notification test fixture: two owners on the disposable database, a notify input with a private
 * in-app title, simulated providers, and readers for deliveries and their queued work.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach } from "vitest";
import type { notify, NotifyInput } from "@/server/modules/notifications/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedEmail } from "@/server/platform/email/simulated-email";
import { createSimulatedPush } from "@/server/platform/push/simulated-push";
import { TEST_DATABASE_URL } from "./test-db";

export const PRIVATE_TITLE = "Synthetic private plan for Q3";

export function notificationFixture(githubIds: readonly [string, string]) {
  const sql = postgres(TEST_DATABASE_URL, { max: 12 });
  const owner = uuidv7();
  const other = uuidv7();
  const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
    withOwner(sql, user, work);

  beforeAll(async () => {
    await runMigrations(TEST_DATABASE_URL);
    await sql`truncate users cascade`;
    const [ownerGid, otherGid] = githubIds;
    for (const [id, gid] of [
      [owner, ownerGid],
      [other, otherGid],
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
        await tx`delete from notifications`;
        await tx`delete from notification_rules`;
        await tx`delete from push_subscriptions`;
        await tx`delete from workflow_records`;
        await tx`delete from automation_definitions`;
        await tx`delete from user_settings`;
      });
    }
  });
  afterAll(async () => {
    await sql.end();
  });

  const input = (overrides: Partial<NotifyInput> = {}): NotifyInput => ({
    userId: owner,
    type: "automation_paused",
    priority: "high",
    title: PRIVATE_TITLE,
    reason: "Synthetic reason",
    link: "/automations",
    dedupeKey: `synthetic:${uuidv7()}`,
    ...overrides,
  });

  const deliveries = async (notificationId: string) =>
    await as(
      owner,
      (tx) => tx<{ id: string; channel: string; status: string; outcome_code: string | null }[]>`
        select id, channel, status, outcome_code from notification_deliveries
        where notification_id = ${notificationId} order by channel`,
    );

  const emailDelivery = async (notificationId: string) =>
    (await deliveries(notificationId)).find(({ channel }) => channel === "email");

  const waitSeconds = async (deliveryId: string) => {
    const rows = await as(
      owner,
      (tx) => tx<{ wait: number }[]>`
        select extract(epoch from next_attempt_at - now())::int as wait from workflow_records
        where kind = 'notification_delivery' and subject_id = ${deliveryId}`,
    );
    return rows[0]?.wait ?? Number.NaN;
  };

  return { sql, owner, other, as, input, deliveries, emailDelivery, waitSeconds };
}

export function simulatedProviders() {
  return {
    email: createSimulatedEmail(),
    push: createSimulatedPush(),
    appUrl: "https://sage.example",
  };
}

/** Quiet hours around now in UTC, or away from now (the owners have no profile, so UTC). */
export function quietNow(isQuiet: boolean) {
  const hour = new Date().getUTCHours();
  const pad = (value: number) => String((value + 24) % 24).padStart(2, "0");
  return isQuiet
    ? { isEnabled: true, start: `${pad(hour - 1)}:00`, end: `${pad(hour + 2)}:00` }
    : { isEnabled: true, start: `${pad(hour + 3)}:00`, end: `${pad(hour + 4)}:00` };
}

export function created(result: Awaited<ReturnType<typeof notify>>) {
  if (result.status !== "created") {
    throw new Error(`expected created, got ${result.status}`);
  }
  return result;
}
