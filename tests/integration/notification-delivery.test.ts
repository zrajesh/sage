import { describe, expect, it, vi } from "vitest";
import {
  actOnNotification,
  addPushDevice,
  deliverNotification,
  getNotificationSettings,
  listNotifications,
  markAllNotificationsRead,
  notify,
  sendTestNotification,
  updateNotificationPreferences,
  updateNotificationRule,
} from "@/server/modules/notifications/service";
import {
  created,
  notificationFixture,
  quietNow,
  simulatedProviders,
} from "../helpers/notifications";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const { owner, other, as, input, deliveries, emailDelivery } = notificationFixture([
  "9903",
  "9904",
]);

const setPreferences = (body: Parameters<typeof updateNotificationPreferences>[1]["body"]) =>
  as(owner, (tx) => updateNotificationPreferences(tx, { userId: owner, body }));
const addDevice = (endpoint: string) =>
  as(owner, (tx) =>
    addPushDevice(tx, { userId: owner, body: { endpoint, keys: { p256dh: "k", auth: "a" } } }),
  );
const deliverAll = async (id: string, providers: ReturnType<typeof simulatedProviders>) => {
  for (const { id: deliveryId } of await deliveries(id)) {
    await as(owner, (tx) => deliverNotification(tx, { deliveryId, providers }));
  }
};
const deliverEmail = async (id: string, providers: ReturnType<typeof simulatedProviders>) => {
  const deliveryId = (await emailDelivery(id))?.id ?? "";
  await as(owner, (tx) => deliverNotification(tx, { deliveryId, providers }));
  return await emailDelivery(id);
};

describe("delivery", () => {
  it("sends the public title only, never the in-app title, by email and push", async () => {
    await setPreferences({ emailAddress: "owner@example.test", quietHours: quietNow(false) });
    await addDevice("https://push.example/device-1");
    const providers = simulatedProviders();
    const { email, push } = providers;
    const { id } = created(await as(owner, (tx) => notify(tx, input())));
    await deliverAll(id, providers);
    expect((await deliveries(id)).every(({ status }) => status === "sent")).toBe(true);
    expect(email.outbox).toMatchObject([
      { to: "owner@example.test", subject: "Sage paused an automation" },
    ]);
    expect(email.outbox[0]?.text).toContain("https://sage.example/automations");
    expect(JSON.stringify([email.outbox, push.sent])).not.toContain("Synthetic private");
    expect(push.sent).toEqual([
      {
        endpoint: "https://push.example/device-1",
        message: { title: "Sage paused an automation", url: "/automations" },
      },
    ]);
  });

  it("sends once: a delivery that already went out is not sent again", async () => {
    await setPreferences({ emailAddress: "owner@example.test" });
    const providers = simulatedProviders();
    const { id } = created(await as(owner, (tx) => notify(tx, input())));
    await deliverEmail(id, providers);
    await deliverEmail(id, providers);
    expect(providers.email.outbox).toHaveLength(1);
  });

  it("skips email without an address and push without a device, and drops gone devices", async () => {
    await addDevice("https://push.example/gone/old");
    const { id } = created(await as(owner, (tx) => notify(tx, input())));
    await deliverAll(id, simulatedProviders());
    expect((await deliveries(id)).map(({ outcome_code }) => outcome_code)).toEqual([
      "no_address",
      "no_device",
    ]);
    const { pushDevices } = await as(owner, (tx) => getNotificationSettings(tx));
    expect(pushDevices).toBe(0);
  });

  it("stops at the daily limit; urgent items do not count and still go", async () => {
    await setPreferences({
      dailyLimit: 1,
      emailAddress: "owner@example.test",
      quietHours: quietNow(false),
    });
    const providers = simulatedProviders();
    const outcomes: (string | undefined)[] = [];
    for (const priority of ["high", "high", "urgent"] as const) {
      const { id } = created(await as(owner, (tx) => notify(tx, input({ priority }))));
      const { outcome_code: code = null, status } = (await deliverEmail(id, providers)) ?? {};
      outcomes.push(code ?? status);
    }
    expect(outcomes).toEqual(["sent", "daily_limit", "sent"]);
  });

  it("skips a delivery whose channel was turned off after it was queued", async () => {
    await setPreferences({ emailAddress: "owner@example.test" });
    const { id } = created(await as(owner, (tx) => notify(tx, input())));
    await as(owner, (tx) =>
      updateNotificationRule(tx, {
        userId: owner,
        type: "automation_paused",
        body: { email: false },
      }),
    );
    const providers = simulatedProviders();
    expect((await deliverEmail(id, providers))?.outcome_code).toBe("rule_off");
    expect(providers.email.outbox).toHaveLength(0);
  });
});

describe("inbox actions", () => {
  it("marks read, dismisses, filters and marks all read", async () => {
    const first = created(await as(owner, (tx) => notify(tx, input())));
    const second = created(await as(owner, (tx) => sendTestNotification(tx, { userId: owner })));
    created(await as(owner, (tx) => notify(tx, input({ priority: "low" }))));
    await as(owner, (tx) => actOnNotification(tx, { id: first.id, action: "read" }));
    await as(owner, (tx) => actOnNotification(tx, { id: second.id, action: "dismiss" }));
    const { items: unread, unreadCount } = await as(owner, (tx) =>
      listNotifications(tx, { isUnreadOnly: true }),
    );
    expect(unread).toHaveLength(1);
    expect(unreadCount).toBe(1);
    const all = await as(owner, (tx) => listNotifications(tx, { isUnreadOnly: false }));
    expect(all.items.map(({ id }) => id)).not.toContain(second.id);
    const low = await as(owner, (tx) =>
      listNotifications(tx, { isUnreadOnly: false, priority: "low" }),
    );
    expect(low.items).toHaveLength(1);
    expect(await as(owner, (tx) => markAllNotificationsRead(tx))).toBe(1);
    const after = await as(owner, (tx) => listNotifications(tx, { isUnreadOnly: true }));
    expect(after.items).toEqual([]);
  });

  it("restores a dismissed notification as it was: unread stays unread, read stays read", async () => {
    const unreadOne = created(await as(owner, (tx) => notify(tx, input())));
    const readOne = created(await as(owner, (tx) => notify(tx, input({ priority: "low" }))));
    const act = (id: string, action: "read" | "dismiss" | "restore") =>
      as(owner, (tx) => actOnNotification(tx, { id, action }));
    await act(readOne.id, "read");
    await act(unreadOne.id, "dismiss");
    await act(readOne.id, "dismiss");
    expect((await as(owner, (tx) => listNotifications(tx, { isUnreadOnly: false }))).items).toEqual(
      [],
    );
    await act(unreadOne.id, "restore");
    await act(readOne.id, "restore");
    const { items, unreadCount } = await as(owner, (tx) =>
      listNotifications(tx, { isUnreadOnly: false }),
    );
    const statusOf = (id: string) => items.find((item) => item.id === id)?.status;
    expect(statusOf(unreadOne.id)).toBe("unread");
    expect(statusOf(readOne.id)).toBe("read");
    expect(unreadCount).toBe(1);
    // Restore never changes an item that is not dismissed, and Read never revives a dismissed one.
    await act(readOne.id, "restore");
    await act(unreadOne.id, "dismiss");
    await act(unreadOne.id, "read");
    const after = await as(owner, (tx) => listNotifications(tx, { isUnreadOnly: false }));
    expect(after.items.map(({ id, status }) => [id, status])).toEqual([[readOne.id, "read"]]);
  });

  it("holds back a second test within a minute by its cooldown", async () => {
    const send = () => as(owner, (tx) => sendTestNotification(tx, { userId: owner }));
    expect((await send()).status).toBe("created");
    expect((await send()).status).toBe("cooldown");
  });

  it("keeps owners apart", async () => {
    const { id } = created(await as(owner, (tx) => notify(tx, input())));
    const theirs = await as(other, (tx) => listNotifications(tx, { isUnreadOnly: false }));
    expect(theirs.items).toHaveLength(0);
    await expect(
      as(other, (tx) => actOnNotification(tx, { id, action: "dismiss" })),
    ).rejects.toMatchObject({ status: 404 });
    expect(await as(other, (tx) => markAllNotificationsRead(tx))).toBe(0);
  });
});

describe("settings", () => {
  it("returns default rules and preferences, then the owner's changes", async () => {
    const { preferences: before, rules: rulesBefore } = await as(owner, (tx) =>
      getNotificationSettings(tx),
    );
    expect(before).toEqual({
      quietHours: { isEnabled: false, start: "22:00", end: "07:00" },
      dailyLimit: 10,
      emailAddress: null,
    });
    expect(rulesBefore.map(({ type }) => type)).toEqual([
      "automation_paused",
      "research_done",
      "briefing_ready",
      "shopping_done",
      "price_drop",
      "backup_failed",
      "backup_download_due",
      "test",
    ]);
    await setPreferences({ dailyLimit: 3 });
    await as(owner, (tx) =>
      updateNotificationRule(tx, { userId: owner, type: "test", body: { push: false } }),
    );
    const { preferences, rules } = await as(owner, (tx) => getNotificationSettings(tx));
    const { dailyLimit, quietHours } = preferences;
    expect([dailyLimit, quietHours.isEnabled]).toEqual([3, false]);
    expect(rules.find(({ type }) => type === "test")?.push).toBe(false);
  });

  it("falls back to defaults field by field when stored preferences are damaged", async () => {
    const damaged = { notifications: { dailyLimit: "lots", emailAddress: "owner@example.test" } };
    await as(
      owner,
      (tx) =>
        tx`insert into user_settings (user_id, settings) values (${owner}, ${tx.json(damaged)})`,
    );
    const { preferences } = await as(owner, (tx) => getNotificationSettings(tx));
    const { dailyLimit, emailAddress } = preferences;
    expect([dailyLimit, emailAddress]).toEqual([10, "owner@example.test"]);
  });
});
