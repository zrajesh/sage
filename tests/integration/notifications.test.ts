import { describe, expect, it, vi } from "vitest";
import { createAutomation, startManualRun } from "@/server/modules/automations/manage";
import { runOccurrence } from "@/server/modules/automations/service";
import {
  deliverNotification,
  listNotifications,
  notify,
  updateNotificationPreferences,
  updateNotificationRule,
} from "@/server/modules/notifications/service";
import { uuidv7 } from "@/server/platform/db/ids";
import {
  created,
  notificationFixture,
  PRIVATE_TITLE,
  quietNow,
  simulatedProviders,
} from "../helpers/notifications";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const { owner, as, input, deliveries, waitSeconds } = notificationFixture(["9901", "9902"]);

const inbox = () => as(owner, (tx) => listNotifications(tx, { isUnreadOnly: false }));
const setRule = (body: Parameters<typeof updateNotificationRule>[1]["body"]) =>
  as(owner, (tx) => updateNotificationRule(tx, { userId: owner, type: "automation_paused", body }));

describe("recording notifications", () => {
  it("adds an unread inbox item and queues push and email at once outside quiet hours", async () => {
    const { id, channels } = created(await as(owner, (tx) => notify(tx, input())));
    expect(channels).toEqual(["push", "email"]);
    const { items, unreadCount } = await inbox();
    expect(unreadCount).toBe(1);
    expect(items).toMatchObject([
      { id, type: "automation_paused", priority: "high", title: PRIVATE_TITLE, status: "unread" },
    ]);
    const queued = await deliveries(id);
    expect(queued.map(({ channel, status }) => [channel, status])).toEqual([
      ["email", "pending"],
      ["push", "pending"],
    ]);
    for (const { id: deliveryId } of queued) {
      expect(await waitSeconds(deliveryId)).toBeLessThanOrEqual(0);
    }
  });

  it("records the same condition once within its cooldown, even under concurrent calls", async () => {
    const dedupeKey = `synthetic:${uuidv7()}`;
    const results = await Promise.all(
      Array.from({ length: 10 }, () => as(owner, (tx) => notify(tx, input({ dedupeKey })))),
    );
    expect(results.filter(({ status }) => status === "created")).toHaveLength(1);
    expect(results.filter(({ status }) => status === "cooldown")).toHaveLength(9);
    expect((await as(owner, (tx) => notify(tx, input()))).status).toBe("created");
  });

  it("notifies again once the cooldown is zero", async () => {
    await setRule({ cooldownMinutes: 0 });
    const dedupeKey = "synthetic:repeat";
    expect((await as(owner, (tx) => notify(tx, input({ dedupeKey })))).status).toBe("created");
    expect((await as(owner, (tx) => notify(tx, input({ dedupeKey })))).status).toBe("created");
  });
});

describe("rules", () => {
  it("records nothing for a muted type", async () => {
    await setRule({ isMuted: true });
    expect((await as(owner, (tx) => notify(tx, input()))).status).toBe("muted");
    expect((await inbox()).items).toHaveLength(0);
  });

  it("keeps push and email for priorities at or above the threshold, the inbox for all", async () => {
    await setRule({ minPriority: "urgent", email: false });
    const high = created(await as(owner, (tx) => notify(tx, input({ priority: "high" }))));
    expect(high.channels).toEqual([]);
    const urgent = created(await as(owner, (tx) => notify(tx, input({ priority: "urgent" }))));
    expect(urgent.channels).toEqual(["push"]);
    expect((await inbox()).items).toHaveLength(2);
  });

  it("leaves the inbox out when the type's in-app channel is off but still delivers", async () => {
    await setRule({ inApp: false });
    const { channels } = created(await as(owner, (tx) => notify(tx, input())));
    expect(channels).toEqual(["push", "email"]);
    const { items, unreadCount } = await inbox();
    expect(items).toHaveLength(0);
    expect(unreadCount).toBe(0);
  });
});

describe("quiet hours", () => {
  it("holds non-urgent push and email until quiet hours end; urgent goes at once", async () => {
    await as(owner, (tx) =>
      updateNotificationPreferences(tx, { userId: owner, body: { quietHours: quietNow(true) } }),
    );
    const held = created(await as(owner, (tx) => notify(tx, input({ priority: "high" }))));
    const [heldDelivery] = await deliveries(held.id);
    const wait = await waitSeconds(heldDelivery?.id ?? "");
    expect(wait).toBeGreaterThan(3600);
    expect(wait).toBeLessThanOrEqual(2 * 3600);

    const urgent = created(await as(owner, (tx) => notify(tx, input({ priority: "urgent" }))));
    const [urgentDelivery] = await deliveries(urgent.id);
    expect(await waitSeconds(urgentDelivery?.id ?? "")).toBeLessThanOrEqual(0);
  });

  it("delivers only urgent items while quiet hours are on", async () => {
    await as(owner, (tx) =>
      updateNotificationPreferences(tx, {
        userId: owner,
        body: { quietHours: quietNow(true), emailAddress: "owner@example.test" },
      }),
    );
    const providers = simulatedProviders();
    const outcomes: (string | null)[][] = [];
    for (const priority of ["high", "urgent"] as const) {
      const { id } = created(await as(owner, (tx) => notify(tx, input({ priority }))));
      for (const { id: deliveryId } of await deliveries(id)) {
        await as(owner, (tx) => deliverNotification(tx, { deliveryId, providers }));
      }
      outcomes.push(
        (await deliveries(id)).map(({ outcome_code, status }) => outcome_code ?? status),
      );
    }
    expect(outcomes).toEqual([
      ["quiet_hours", "quiet_hours"],
      ["sent", "no_device"],
    ]);
    expect(providers.email.outbox).toHaveLength(1);
  });
});

describe("automation auto-pause", () => {
  it("tells the owner once when the third failure in a row pauses an automation", async () => {
    const automationId = await as(owner, (tx) =>
      createAutomation(tx, {
        userId: owner,
        body: {
          name: "Synthetic failing plan",
          trigger: { type: "schedule", schedule: { frequency: "daily", time: "08:00" } },
          action: { type: "create_task", title: "Synthetic" },
          permissions: ["create_tasks"],
        },
      }),
    );
    const failing = () => Promise.reject(new Error("synthetic failure"));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const runId = await as(owner, (tx) =>
        startManualRun(tx, { userId: owner, id: automationId }),
      );
      await as(owner, (tx) => runOccurrence(tx, { userId: owner, runId, runAction: failing }));
    }
    expect((await inbox()).items).toMatchObject([
      {
        type: "automation_paused",
        priority: "high",
        title: '"Synthetic failing plan" was paused',
        link: `/automations/${automationId}`,
      },
    ]);
  });
});
