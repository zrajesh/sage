import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { connectAccount } from "@/server/modules/integrations/service";
import type { NeedsReplyItem } from "@/server/modules/gmail/service";
import {
  listOpenSuggestions,
  planScans,
  runScan,
  type ScanDeps,
} from "@/server/modules/suggestions/service";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedOAuth } from "@/server/platform/oauth/simulated-oauth";
import { REQUESTED_SCOPES } from "@/server/platform/oauth/types";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const DAY_MS = 86_400_000;

const noMail = () => Promise.reject(new Error("not called"));

function deps(
  userId: string,
  needsReply: ScanDeps["needsReply"] = noMail,
  extra: Partial<ScanDeps> = {},
): ScanDeps {
  return { db: sql, userId, now: () => new Date(), needsReply, ...extra };
}

const as = <T>(userId: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, userId, work);

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const isoDay = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

async function seedProject(input: { name: string; idleDays: number; status?: string }) {
  const { name, idleDays, status = "active" } = input;
  const id = uuidv7();
  await as(
    owner,
    (tx) => tx`
      insert into projects (id, user_id, name, status, last_activity_at)
      values (${id}, ${owner}, ${name}, ${status}, ${daysAgo(idleDays)})`,
  );
  return id;
}

async function seedTask(input: { title: string; due: number; status?: string }) {
  const { title, due, status = "planned" } = input;
  const id = uuidv7();
  await as(
    owner,
    (tx) => tx`
      insert into tasks (id, user_id, title, status, due_date)
      values (${id}, ${owner}, ${title}, ${status}, ${isoDay(due)})`,
  );
  return id;
}

function researchState(topic: string, urls: string[]) {
  return {
    ...{ phase: "done", topic, depth: "quick", cursor: 0, badAnswers: 0, candidates: [] },
    sources: urls.map((url, index) => ({
      ...{ id: `s${String(index)}`, url, title: `Page ${url}` },
      accessedAt: new Date().toISOString(),
    })),
    ...{ facts: [], skipped: [], disagreements: [] },
  };
}

async function seedReport(input: { topic: string; urls: string[]; finishedDaysAgo: number }) {
  const { topic, urls, finishedDaysAgo } = input;
  const id = uuidv7();
  await as(
    owner,
    (tx) => tx`
      insert into research_reports
        (id, user_id, topic, depth, status, state, estimated_tokens, finished_at)
      values (${id}, ${owner}, ${topic}, 'quick', 'done', ${tx.json(researchState(topic, urls))},
        1000, ${daysAgo(finishedDaysAgo)})`,
  );
  return id;
}

async function seedMonitor(topic: string) {
  await as(
    owner,
    (tx) => tx`
      insert into automation_definitions (id, user_id, name, status, trigger, action)
      values (${uuidv7()}, ${owner}, ${`Watch: ${topic}`}, 'active',
        ${tx.json({
          type: "schedule",
          schedule: { frequency: "weekly", time: "09:00", days: ["mon"] },
        })},
        ${tx.json({ type: "research", topic, depth: "quick" })})`,
  );
}

const open = () => as(owner, listOpenSuggestions);

async function setStatus(kind: string, status: string) {
  await as(owner, (tx) => tx`update suggestions set status = ${status} where kind = ${kind}`);
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, githubId] of [
    [owner, "9961"],
    [stranger, "9962"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${githubId}, 'sim')`,
    );
  }
});

beforeEach(async () => {
  for (const table of [
    "suggestions",
    "suggestion_scans",
    "projects",
    "tasks",
    "research_reports",
  ]) {
    await as(owner, (tx) => tx`delete from ${tx(table)}`);
  }
  await as(owner, (tx) => tx`delete from automation_definitions`);
});

afterAll(async () => {
  await sql.end();
});

describe("suggestion scan", () => {
  it("turns an inactive seeded project into one grounded suggestion without a prompt", async () => {
    const id = await seedProject({ name: "Garden shed", idleDays: 20 });
    await seedProject({ name: "Busy", idleDays: 2 });
    await seedProject({ name: "Paused", idleDays: 40, status: "paused" });

    const summary = await runScan(deps(owner));

    const items = await open();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "inactive_project",
      title: '"Garden shed" has had no activity for 20 days',
      evidence: [{ label: "Garden shed", href: `/projects/${id}`, external: false }],
    });
    expect(summary.found).toBe(1);
  });

  it("counts recent task work as project activity", async () => {
    const projectId = await seedProject({ name: "Kitchen", idleDays: 30 });
    await as(
      owner,
      (tx) => tx`
        insert into tasks (id, user_id, project_id, title, status, updated_at)
        values (${uuidv7()}, ${owner}, ${projectId}, 'Measure', 'in_progress', now())`,
    );
    await runScan(deps(owner));
    expect(await open()).toEqual([]);
  });

  it("finds deadlines at risk and resolves them once the task is done", async () => {
    const late = await seedTask({ title: "Pay invoice", due: -2, status: "in_progress" });
    await seedTask({ title: "Started soon", due: 1, status: "in_progress" });
    await seedTask({ title: "Later", due: 5 });

    await runScan(deps(owner));
    expect((await open()).map(({ title }) => title)).toEqual(['"Pay invoice" was due 2 days ago']);

    await as(
      owner,
      (tx) => tx`update tasks set status = 'completed', completed_at = now() where id = ${late}`,
    );
    const summary = await runScan(deps(owner));
    expect(summary.resolved).toBe(1);
    expect(await open()).toEqual([]);
  });

  it("keeps a dismissal while the facts stay the same and opens it again when they change", async () => {
    const id = await seedTask({ title: "Book venue", due: 1 });
    await runScan(deps(owner));
    await setStatus("deadline_at_risk", "dismissed");

    await runScan(deps(owner));
    expect(await open()).toEqual([]);

    await as(owner, (tx) => tx`update tasks set due_date = ${isoDay(0)} where id = ${id}`);
    await runScan(deps(owner));
    expect((await open()).map(({ title }) => title)).toEqual(['"Book venue" is due today']);
  });

  it("keeps a dismissal when a finding disappears and returns with the same facts", async () => {
    const id = await seedTask({ title: "Renew passport", due: 1 });
    await runScan(deps(owner));
    await setStatus("deadline_at_risk", "dismissed");
    await as(owner, (tx) => tx`update tasks set status = 'in_progress' where id = ${id}`);
    await runScan(deps(owner));
    await as(owner, (tx) => tx`update tasks set status = 'planned' where id = ${id}`);
    await runScan(deps(owner));
    expect(await open()).toEqual([]);
  });
});

async function seedOverdueTasks(count: number, fromDaysAgo: number) {
  await as(
    owner,
    (tx) => tx`
      insert into tasks (id, user_id, title, status, due_date)
      select gen_random_uuid(), ${owner}, 'Backlog ' || n, 'planned',
        current_date - (${fromDaysAgo} + n)
      from generate_series(1, ${count}) as n`,
  );
}

async function seedIdleProjects(count: number, idleDays: number, prefix: string) {
  await as(
    owner,
    (tx) => tx`
      insert into projects (id, user_id, name, status, last_activity_at)
      select gen_random_uuid(), ${owner}, ${prefix} || ' ' || n, 'active', ${daysAgo(idleDays)}
      from generate_series(1, ${count}) as n`,
  );
}

async function statusOf(title: string): Promise<string | undefined> {
  const rows = await as(
    owner,
    (tx) => tx<{ status: string }[]>`select status from suggestions where title like ${title}`,
  );
  return rows[0]?.status;
}

describe("suggestion read limits", () => {
  it("finds an upcoming deadline behind a long overdue backlog and resolves nothing it did not read", async () => {
    await seedTask({ title: "Ancient", due: -400 });
    await runScan(deps(owner));
    expect(await statusOf('"Ancient"%')).toBe("open");

    await seedOverdueTasks(60, 5);
    await seedTask({ title: "Call the plumber", due: 1 });
    const summary = await runScan(deps(owner));

    expect(await statusOf('"Call the plumber" is due tomorrow')).toBe("open");
    // "Ancient" is past the overdue read's limit; it is not done, so it must stay open.
    expect(await statusOf('"Ancient"%')).toBe("open");
    expect(summary.resolved).toBe(0);
  });

  it("reads the least recently active projects first and resolves none when the read is capped", async () => {
    await seedProject({ name: "Garden shed", idleDays: 20 });
    await runScan(deps(owner));
    expect(await statusOf('"Garden shed"%')).toBe("open");

    // 200 more recently active projects: a most-recent-first read would miss "Garden shed".
    await seedIdleProjects(200, 1, "Busy");
    await runScan(deps(owner));
    expect(await statusOf('"Garden shed"%')).toBe("open");

    // 200 even older idle projects fill the read, so "Garden shed" is not read and not resolved.
    await seedIdleProjects(200, 30, "Idle");
    const summary = await runScan(deps(owner));
    expect(await statusOf('"Idle 1" %')).toBe("open");
    expect(await statusOf('"Garden shed"%')).toBe("open");
    expect(summary.resolved).toBe(0);
  });
});

describe("suggestion sources", () => {
  it("compares the two latest reports of an actively monitored topic", async () => {
    await seedMonitor("Heat pumps");
    await seedReport({ topic: "Heat pumps", urls: ["https://a.test/1"], finishedDaysAgo: 8 });
    const latest = await seedReport({
      topic: "heat pumps",
      urls: ["https://a.test/1", "https://b.test/2"],
      finishedDaysAgo: 1,
    });
    await seedReport({ topic: "Not watched", urls: ["https://c.test"], finishedDaysAgo: 9 });
    await seedReport({ topic: "Not watched", urls: ["https://d.test"], finishedDaysAgo: 2 });

    await runScan(deps(owner));

    const items = await open();
    expect(items).toHaveLength(1);
    expect(items[0]?.kind).toBe("topic_changed");
    expect(items[0]?.evidence.map(({ href }) => href)).toEqual([
      `/knowledge/research/${latest}`,
      "https://b.test/2",
    ]);
  });

  it("reads mail only while Gmail is connected, and a failing read leaves mail suggestions alone", async () => {
    const waiting: NeedsReplyItem = {
      ...{ threadId: "thread-1", messageId: "m-1", from: { name: "", email: "ana@example.test" } },
      ...{ subject: "Quote", snippet: "", sentAt: new Date().toISOString(), waitingDays: 3 },
    };
    await runScan(deps(owner, () => Promise.resolve([waiting])));
    expect(await open()).toEqual([]);

    await connectAccount({
      ...{ db: sql, userId: owner, now: new Date(), code: "sim-ok" },
      oauth: createSimulatedOAuth("google", REQUESTED_SCOPES.google),
      keyring: createKeyring({ secret: "suggestions-test-key" }),
      redirectUri: "http://localhost:3000/api/v1/integrations/google/callback",
    });
    await runScan(deps(owner, () => Promise.resolve([waiting])));
    expect((await open()).map(({ title }) => title)).toEqual(["Reply to ana@example.test"]);

    const summary = await runScan(
      deps(owner, () => new Promise(() => undefined), { sourceTimeoutMs: 50 }),
    );
    expect(summary.skipped).toEqual(["unanswered_mail"]);
    expect(await open()).toHaveLength(1);
  });

  it("keeps each owner's suggestions to that owner", async () => {
    await seedProject({ name: "Private", idleDays: 30 });
    await runScan(deps(owner));
    await runScan(deps(stranger));
    expect(await as(stranger, listOpenSuggestions)).toEqual([]);
    const rows = await as(stranger, (tx) => tx`select id from suggestions`);
    expect(rows).toHaveLength(0);
  });
});

describe("planScans", () => {
  it("queues one scan per owner and day, however often it runs", async () => {
    expect(await planScans(sql)).toBe(2);
    expect(await planScans(sql)).toBe(0);
    const work = await as(
      owner,
      (tx) => tx`select input from workflow_records where kind = 'suggestion_scan'`,
    );
    expect(work).toHaveLength(1);
  });
});
