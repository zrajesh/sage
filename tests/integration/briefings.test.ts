import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays } from "@/server/modules/briefings/sources";
import {
  briefingEventText,
  generateBriefing,
  latestOf,
  type BriefingReaders,
} from "@/server/modules/briefings/service";
import { connectAccount } from "@/server/modules/integrations/service";
import type { CalendarEvent } from "@/server/platform/calendar/types";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedOAuth } from "@/server/platform/oauth/simulated-oauth";
import { REQUESTED_SCOPES } from "@/server/platform/oauth/types";
import { PermanentWorkflowError } from "@/server/modules/workflows/service";
import { extractMemories } from "@/workflows/memory-extraction";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const DAY_MS = 86_400_000;
let today = "";

const noReaders: BriefingReaders = {
  events: () => Promise.reject(new Error("not called")),
  needsReply: () => Promise.reject(new Error("not called")),
};

function deps(userId: string, readers: BriefingReaders = noReaders) {
  return { db: sql, userId, now: () => new Date(), readers };
}

/** An instant at noon UTC, `days` from today (the owner's zone is UTC). */
const noon = (days: number) => new Date(Date.parse(`${addDays(today, days)}T12:00:00Z`));

type Seed = {
  title: string;
  status?: string;
  priority?: string;
  due?: number | null;
  completed?: number;
  created?: number;
  projectId?: string | null;
};

async function seedTask(seed: Seed): Promise<string> {
  const { title, status = "planned", priority = "medium", due = null } = seed;
  const { completed, created = -30, projectId = null } = seed;
  const id = uuidv7();
  const dueDate = due === null ? null : addDays(today, due);
  const completedAt = completed === undefined ? null : noon(completed);
  const finalStatus = completed === undefined ? status : "completed";
  await withOwner(
    sql,
    owner,
    (tx) => tx`
      insert into tasks (id, user_id, project_id, title, status, priority, due_date, completed_at,
        created_at)
      values (${id}, ${owner}, ${projectId}, ${title}, ${finalStatus}, ${priority}, ${dueDate},
        ${completedAt}, ${noon(created)})`,
  );
  return id;
}

async function seedProject(name: string): Promise<string> {
  const id = uuidv7();
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into projects (id, user_id, name) values (${id}, ${owner}, ${name})`,
  );
  return id;
}

const titles = (items: readonly { title: string }[]) => items.map(({ title }) => title);

/** Memory extraction queued for a briefing (MEM-2): its inputs. */
async function extractionsFor(briefingId: string): Promise<unknown[]> {
  const rows = await withOwner(
    sql,
    owner,
    (tx) => tx<{ input: unknown }[]>`
      select input from workflow_records
      where kind = 'memory_extraction' and subject_id = ${briefingId}`,
  );
  return rows.map(({ input }) => input);
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, githubId] of [
    [owner, "9951"],
    [stranger, "9952"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${githubId}, 'sim')`,
    );
  }
  const [row] = await sql<
    { today: string }[]
  >`select (now() at time zone 'UTC')::date::text as today`;
  today = row?.today ?? "";
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("weekly review", () => {
  it("contains only the seeded week's activity (BRF-2 acceptance)", async () => {
    const garden = await seedProject("Garden");
    const old = await seedProject("Old shed");
    await seedTask({ title: "Plant beans", completed: -2, projectId: garden });
    await seedTask({ title: "Order soil", completed: 0, created: -1, projectId: garden });
    await seedTask({ title: "Paint shed", completed: -12, projectId: old });
    await seedTask({ title: "Fix gate", due: -3 });
    await seedTask({ title: "Old bill", due: -9 });
    await seedTask({ title: "Cancelled call", status: "cancelled", due: -2 });
    await seedTask({ title: "Prune roses", due: 3 });
    await seedTask({ title: "Renew passport", priority: "high" });
    await seedTask({ title: "Far trip", due: 10 });

    const {
      content: { from, to, sections },
    } = await generateBriefing(deps(owner), "weekly");
    expect(from).toBe(addDays(today, -6));
    expect(to).toBe(today);
    const section = (id: string) => sections.find((entry) => entry.id === id);
    expect(titles(section("completed")?.items ?? [])).toEqual(["Plant beans", "Order soil"]);
    expect(titles(section("slipped")?.items ?? [])).toEqual(["Fix gate"]);
    expect(titles(section("projects")?.items ?? [])).toEqual(["Garden"]);
    expect(section("projects")?.items[0]?.detail).toBe("2 tasks done, 1 added");
    expect(titles(section("next")?.items ?? []).sort()).toEqual(["Prune roses", "Renew passport"]);
    const everything = sections.flatMap(({ items }) => titles(items));
    for (const outside of ["Paint shed", "Old bill", "Cancelled call", "Far trip", "Old shed"]) {
      expect(everything).not.toContain(outside);
    }
    // Every item links to its record (BRF-3).
    for (const { href, key } of sections.flatMap(({ items }) => items)) {
      expect(href).toMatch(/^\/(tasks|projects)\/[0-9a-f-]{36}$/);
      expect(href.endsWith(key.split(":")[1] ?? "none")).toBe(true);
    }
  });

  it("generating again replaces the period's review and another owner sees none", async () => {
    const first = await generateBriefing(deps(owner), "weekly");
    const second = await generateBriefing(deps(owner), "weekly");
    expect(second.id).toBe(first.id);
    const [count] = await withOwner(
      sql,
      owner,
      (tx) => tx<{ n: number }[]>`select count(*)::int as n from briefings where kind = 'weekly'`,
    );
    expect(count?.n).toBe(1);
    const latest = await withOwner(sql, owner, (tx) => latestOf(tx, "weekly"));
    expect(latest?.id).toBe(second.id);
    expect(await withOwner(sql, stranger, (tx) => latestOf(tx, "weekly"))).toBeNull();
  });
});

describe("daily briefing", () => {
  it("lists due and overdue tasks and names the sources that are not connected (BRF-1, BRF-4)", async () => {
    await seedTask({ title: "Call the plumber", due: 0, priority: "high" });
    const {
      content: { from, sections, focus, unavailable, summary },
    } = await generateBriefing(deps(owner), "daily");
    expect(from).toBe(today);
    const tasks = sections.find(({ id }) => id === "tasks");
    expect(titles(tasks?.items ?? [])).toEqual(
      expect.arrayContaining(["Call the plumber", "Fix gate", "Old bill"]),
    );
    expect(titles(tasks?.items ?? [])).not.toContain("Prune roses");
    expect(titles(focus).slice(0, 2)).toEqual(["Old bill", "Fix gate"]);
    expect(unavailable.map(({ source, reason }) => `${source}:${reason}`)).toEqual([
      "calendar:not_connected",
      "mail:not_connected",
      "github:not_connected",
    ]);
    expect(summary).toContain("Calendar is not connected.");
    const { id, content } = (await withOwner(sql, owner, (tx) => latestOf(tx, "daily"))) ?? {};
    expect(content?.summary).toBe(summary);
    // No mail or calendar items: nothing to learn from (MEM-2).
    expect(await extractionsFor(id ?? "")).toEqual([]);
  });

  it("shows a connected source's items and reports one that fails as unavailable", async () => {
    await connectAccount({
      db: sql,
      userId: owner,
      oauth: createSimulatedOAuth("google", REQUESTED_SCOPES.google),
      keyring: createKeyring({ secret: "briefing-test-key" }),
      now: new Date(),
      code: "sim-ok",
      codeVerifier: "v",
      redirectUri: "http://localhost:3000/api/v1/integrations/google/callback",
    });
    const start = noon(0);
    const event: CalendarEvent = {
      ...{ id: "ev1", title: "Dentist", description: "", location: "", isAllDay: false },
      ...{ start: start.toISOString(), end: new Date(start.getTime() + DAY_MS / 24).toISOString() },
      ...{ isBusy: true, status: "confirmed", organizer: "", attendees: [] },
      ...{ ownResponse: "accepted", etag: "e1" },
      link: "https://www.google.com/calendar/event?eid=ZXYx",
    };
    const readers: BriefingReaders = {
      events: () => Promise.resolve([event]),
      needsReply: () => Promise.reject(new Error("provider down")),
    };
    const {
      content: { sections, unavailable },
    } = await generateBriefing(deps(owner, readers), "daily");
    const calendar = sections.find(({ id }) => id === "calendar");
    const href = "https://www.google.com/calendar/event?eid=ZXYx";
    expect(calendar?.items[0]).toMatchObject({ title: "Dentist", detail: "12:00", href });
    expect(unavailable.map(({ source, reason }) => `${source}:${reason}`)).toEqual([
      "mail:unavailable",
      "github:not_connected",
    ]);
    expect(sections.find(({ id }) => id === "mail")?.note).toBe("Mail could not be read just now.");
  });

  it("stops a source that runs past its time limit and reports it as unavailable (B8)", async () => {
    let seen: AbortSignal | undefined;
    const readers: BriefingReaders = {
      events: () => Promise.resolve([]),
      needsReply: (signal) => {
        seen = signal;
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new Error("stopped"));
          });
        });
      },
    };
    const {
      content: { unavailable },
    } = await generateBriefing({ ...deps(owner, readers), sourceTimeoutMs: 200 }, "daily");
    expect(seen?.aborted).toBe(true);
    expect(unavailable.map(({ source, reason }) => `${source}:${reason}`)).toContain(
      "mail:unavailable",
    );
  });
});

describe("memory from the daily briefing (MEM-2)", () => {
  it("queues memory extraction once from the mail and calendar items, as outside text (MEM-2)", async () => {
    const start = noon(0);
    const event: CalendarEvent = {
      ...{ id: "ev2", title: "Piano lesson", description: "", location: "", isAllDay: true },
      ...{ start: start.toISOString(), end: start.toISOString(), isBusy: true },
      ...{ status: "confirmed", organizer: "", attendees: [], ownResponse: "accepted", etag: "e2" },
      link: "",
    };
    const mail = {
      ...{ threadId: "t1", messageId: "m1", subject: "Choir rehearsal moved", snippet: "" },
      ...{ from: { name: "Choir Lead", email: "lead@example.test" }, sentAt: start.toISOString() },
      waitingDays: 2,
    };
    const readers: BriefingReaders = {
      events: () => Promise.resolve([event]),
      needsReply: () => Promise.resolve([mail]),
    };
    const { id } = await generateBriefing(deps(owner, readers), "daily");
    await generateBriefing(deps(owner, readers), "daily");
    expect(await extractionsFor(id)).toEqual([{ briefingId: id }]);
    const text = await withOwner(sql, owner, (tx) => briefingEventText(tx, id));
    expect(text?.split("\n")).toEqual([
      "Calendar event: Piano lesson (All day)",
      "Mail: Choir rehearsal moved (Choir Lead · Waiting 2 days)",
    ]);
    // Another owner cannot read it, and a weekly review queues nothing.
    expect(await withOwner(sql, stranger, (tx) => briefingEventText(tx, id))).toBeUndefined();
    const weekly = await generateBriefing(deps(owner, readers), "weekly");
    expect(await extractionsFor(weekly.id)).toEqual([]);
  });

  it("the extraction work runs on the briefing, ends quietly when it is gone, refuses bad input", async () => {
    const job = {
      userId: owner,
      renewLease: () => Promise.resolve(true),
      resumeAt: () => undefined,
    };
    const latest = await withOwner(sql, owner, (tx) => latestOf(tx, "daily"));
    // The simulated model finds nothing to keep, so the run only has to finish.
    await expect(
      extractMemories({ ...job, input: { briefingId: latest?.id ?? "" } }),
    ).resolves.toBeUndefined();
    await expect(
      extractMemories({ ...job, input: { briefingId: uuidv7() } }),
    ).resolves.toBeUndefined();
    await expect(extractMemories({ ...job, input: { briefingId: "nope" } })).rejects.toBeInstanceOf(
      PermanentWorkflowError,
    );
  });
});
