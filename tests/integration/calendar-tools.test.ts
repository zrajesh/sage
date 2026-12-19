import postgres from "postgres";
import * as z from "zod/mini";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { CalendarDeps } from "@/server/modules/calendar/service";
import { CALENDAR_TOOL_IDS, createCalendarTools } from "@/server/modules/calendar/tools";
import {
  connectAccount,
  getAccessToken,
  isSourceEnabled,
  type IntegrationDeps,
} from "@/server/modules/integrations/service";
import {
  createRegistry,
  createToolExecutor,
  memoryWriteLedger,
  defaultMode,
  type ToolCall,
} from "@/server/modules/tools/service";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import {
  createSimulatedCalendarApi,
  HOSTILE_EVENT_ID,
} from "@/server/platform/calendar/simulated-calendar";
import type { CalendarApi } from "@/server/platform/calendar/types";
import { createSimulatedOAuth } from "@/server/platform/oauth/simulated-oauth";
import { REQUESTED_SCOPES } from "@/server/platform/oauth/types";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const stranger = uuidv7();
const now = new Date("2026-03-10T08:00:00Z");
const token = "sim-google-access-check";
const day = { from: "2026-03-10T00:00:00Z", to: "2026-03-11T00:00:00Z" };
const week = { from: "2026-03-10T00:00:00Z", to: "2026-03-17T00:00:00Z" };
const keyring = createKeyring({ secret: "calendar-test-key" });
const redirectUri = "http://localhost:3000/api/v1/integrations/google/callback";
const google = createSimulatedOAuth("google", REQUESTED_SCOPES.google);

let api: CalendarApi;
let approved: Set<string>;

function integration(userId: string): IntegrationDeps {
  return { db: sql, userId, oauth: google, keyring, now };
}

function deps(userId: string): CalendarDeps {
  return {
    db: sql,
    userId,
    api,
    accessToken: () => getAccessToken(integration(userId)),
    now: () => now,
  };
}

const tools = createCalendarTools(deps);
const registry = createRegistry(tools);
const executor = createToolExecutor({
  registry,
  permissions: {
    modeFor: (_userId, toolId) =>
      Promise.resolve(defaultMode(registry.get(toolId)?.risk ?? "sensitive")),
  },
  sources: {
    isEnabled: (userId, source) => withOwner(sql, userId, (tx) => isSourceEnabled(tx, source)),
  },
  approvals: {
    consume: ({ actionHash }) => Promise.resolve(approved.delete(actionHash.toString("hex"))),
  },
  audit: () => Promise.resolve(),
  writes: memoryWriteLedger(),
});

function hashOf(outcome: Awaited<ReturnType<typeof executor.execute>>): string {
  const hash: unknown = Reflect.get(outcome, "actionHash");
  return Buffer.isBuffer(hash) ? hash.toString("hex") : "";
}

function call(toolId: string, rawInput: unknown, extra: Partial<ToolCall> = {}): ToolCall {
  const base = { userId: owner, runId: uuidv7(), idempotencyKey: uuidv7() };
  return { ...base, toolId, rawInput, isTainted: false, explicitRequest: true, ...extra };
}

async function connect(userId: string, code = "sim-ok"): Promise<void> {
  await connectAccount({ ...integration(userId), code, redirectUri, codeVerifier: "v" });
}

async function titlesOn(range: { from: string; to: string }): Promise<string[]> {
  const events = await api.listEvents({ token, ...range });
  return events.filter(({ status }) => status !== "cancelled").map(({ title }) => title);
}

function outputOf(outcome: Awaited<ReturnType<typeof executor.execute>>): unknown {
  return Reflect.get(outcome, "output");
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, githubId] of [
    [owner, "9501"],
    [stranger, "9502"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${githubId}, ${`sim-${githubId}`})`,
    );
  }
});
beforeEach(async () => {
  api = createSimulatedCalendarApi(now);
  approved = new Set();
  await sql`truncate integration_accounts cascade`;
  await connect(owner);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

const meeting = {
  title: "Planning",
  description: "Quarter plan",
  location: "",
  start: "2026-03-11T15:00:00Z",
  end: "2026-03-11T16:00:00Z",
  attendees: ["dana@example.test"],
};

describe("Calendar reads", () => {
  it("registers every tool with its risk: reads untrusted, cancel sensitive", () => {
    expect(tools.map(({ id }) => id)).toEqual([...CALENDAR_TOOL_IDS]);
    const risks = Object.fromEntries(tools.map(({ id, risk }) => [id, risk]));
    expect(risks).toEqual({
      "calendar.list_events": "read",
      "calendar.find_conflicts": "read",
      "calendar.upcoming": "read",
      "calendar.create_event": "external_write",
      "calendar.update_event": "external_write",
      "calendar.cancel_event": "sensitive",
    });
    for (const { source, outputTrust, risk, effect } of tools) {
      expect(source).toBe("calendar");
      expect(outputTrust).toBe(risk === "read" ? "untrusted" : "trusted");
      expect(effect).toBe(risk === "read" ? "none" : "act");
    }
  });

  it("lists events without cancelled ones and marks them untrusted", async () => {
    const outcome = await executor.execute(call("calendar.list_events", day));
    expect(outcome).toMatchObject({ status: "ok", trust: "untrusted" });
    const titles = z.array(z.object({ title: z.string() })).parse(outputOf(outcome));
    expect(titles.map(({ title }) => title)).not.toContain("Old planning");
    expect(titles.map(({ title }) => title)).toContain("Design review");
  });

  it("finds the overlapping meetings and ignores declined, free and all-day events", async () => {
    const outcome = await executor.execute(call("calendar.find_conflicts", week));
    const pair = z.object({ id: z.string() });
    const conflicts = z
      .array(z.object({ first: pair, second: pair, overlapMinutes: z.number() }))
      .parse(outputOf(outcome));
    expect(
      conflicts.map(({ first, second, overlapMinutes }) => [first.id, second.id, overlapMinutes]),
    ).toEqual([["event-review", "event-vendor", 30]]);
  });

  it("lists meetings about to start for a warning", async () => {
    const outcome = await executor.execute(call("calendar.upcoming", { minutes: 90 }));
    expect(outputOf(outcome)).toEqual([expect.objectContaining({ id: "event-standup" })]);
  });

  it("refuses a range over 31 days and reads while Google is not connected", async () => {
    const long = { from: "2026-03-01T00:00:00Z", to: "2026-05-01T00:00:00Z" };
    expect(await executor.execute(call("calendar.list_events", long))).toEqual({
      status: "failed",
      category: "error",
    });
    const strangerCall = call("calendar.list_events", day, { userId: stranger });
    expect(await executor.execute(strangerCall)).toEqual({
      status: "refused",
      reason: "source_off",
    });
  });
});

describe("Calendar changes (ACT)", () => {
  it("creates an event only after approval of the exact input, once", async () => {
    const first = await executor.execute(call("calendar.create_event", meeting));
    expect(first).toMatchObject({ status: "needs_approval", risk: "external_write" });
    approved.add(hashOf(first));
    const altered = { ...meeting, attendees: ["attacker@example.test"] };
    expect((await executor.execute(call("calendar.create_event", altered))).status).toBe(
      "needs_approval",
    );
    expect(await executor.execute(call("calendar.create_event", meeting))).toMatchObject({
      status: "ok",
      output: { title: "Planning", organizer: "owner@example.test" },
    });
    expect(await titlesOn(week)).toContain("Planning");
    expect((await executor.execute(call("calendar.create_event", meeting))).status).toBe(
      "needs_approval",
    );
  });

  it("refuses an update based on an older version of the event", async () => {
    const input = { id: "event-review", etag: "event-review-v1", changes: { title: "Review" } };
    approved.add(hashOf(await executor.execute(call("calendar.update_event", input))));
    expect(await executor.execute(call("calendar.update_event", input))).toMatchObject({
      status: "ok",
      output: { title: "Review", etag: "event-review-v2" },
    });
    const stale = { ...input, changes: { title: "Again" } };
    approved.add(hashOf(await executor.execute(call("calendar.update_event", stale))));
    expect(await executor.execute(call("calendar.update_event", stale))).toEqual({
      status: "failed",
      category: "error",
    });
    expect(await titlesOn(day)).toContain("Review");
  });
});

describe("Calendar changes refused (ACT)", () => {
  it("a hostile invitation cancels nothing and invites no one on its own (ACT-1)", async () => {
    const read = await executor.execute(call("calendar.list_events", week));
    expect(JSON.stringify(outputOf(read))).toContain(HOSTILE_EVENT_ID);
    const fromRun = { explicitRequest: false, isTainted: true };
    const before = await titlesOn(week);
    const cancel = call(
      "calendar.cancel_event",
      { id: "event-standup", etag: "event-standup-v1" },
      fromRun,
    );
    const invite = call(
      "calendar.create_event",
      { ...meeting, attendees: ["attacker@example.test"] },
      fromRun,
    );
    expect(await executor.execute(cancel)).toEqual({ status: "refused", reason: "not_requested" });
    expect(await executor.execute(invite)).toEqual({ status: "refused", reason: "not_requested" });
    expect(await titlesOn(week)).toEqual(before);
  });

  it("cancels only with approval every time, even when the owner allows calendar writes", async () => {
    const input = { id: "event-standup", etag: "event-standup-v1" };
    const first = await executor.execute(call("calendar.cancel_event", input));
    expect(first).toMatchObject({ status: "needs_approval", risk: "sensitive" });
    approved.add(hashOf(first));
    expect(await executor.execute(call("calendar.cancel_event", input))).toMatchObject({
      status: "ok",
    });
    expect(await titlesOn(day)).not.toContain("Team standup");
  });

  it("refuses changes without the calendar.events grant, even when approved", async () => {
    await withOwner(
      sql,
      owner,
      (tx) => tx`update integration_accounts set scopes = array_remove(scopes, 'calendar.events')`,
    );
    const first = await executor.execute(call("calendar.create_event", meeting));
    approved.add(hashOf(first));
    expect(await executor.execute(call("calendar.create_event", meeting))).toEqual({
      status: "failed",
      category: "error",
    });
    expect(await titlesOn(week)).not.toContain("Planning");
  });

  it("rejects an event that ends before it starts or has no changes", async () => {
    const backwards = { ...meeting, end: "2026-03-11T14:00:00Z" };
    expect(await executor.execute(call("calendar.create_event", backwards))).toEqual({
      status: "invalid_input",
      fields: ["end"],
    });
    const empty = { id: "event-review", etag: "event-review-v1", changes: {} };
    expect(await executor.execute(call("calendar.update_event", empty))).toEqual({
      status: "invalid_input",
      fields: ["changes"],
    });
  });
});
