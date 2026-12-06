import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  decideSuggestion,
  listSuggestions,
  runScan,
  setAutonomy,
  type ScanDeps,
} from "@/server/modules/suggestions/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import type { Tx } from "@/server/platform/db/tx";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const DAY_MS = 86_400_000;

const deps = (): ScanDeps => ({
  db: sql,
  userId: owner,
  now: () => new Date(),
  needsReply: () => Promise.reject(new Error("not called")),
});
const as = <T>(work: (tx: Tx) => Promise<T>) => withOwner(sql, owner, work);
const isoDay = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
const open = () => as((tx) => listSuggestions(tx, { status: "open" }));
const decide = (id: string, action: "accept" | "dismiss" | "mute" | "unmute") =>
  as((tx) => decideSuggestion(tx, { userId: owner, id, action, at: new Date() }));

async function seedProject(name: string, idleDays: number) {
  const id = uuidv7();
  await as(
    (tx) => tx`insert into projects (id, user_id, name, status, last_activity_at)
      values (${id}, ${owner}, ${name}, 'active', ${new Date(Date.now() - idleDays * DAY_MS)})`,
  );
  return id;
}

async function seedTask(title: string, due: number) {
  const id = uuidv7();
  await as(
    (tx) => tx`insert into tasks (id, user_id, title, status, priority, due_date)
      values (${id}, ${owner}, ${title}, 'inbox', 'low', ${isoDay(due)})`,
  );
  return id;
}

async function onlySuggestion() {
  const [item] = await open();
  if (item === undefined) throw new Error("Expected one open suggestion");
  return item;
}

const taskRow = (id: string) =>
  as(async (tx) => {
    const [row] = await tx<
      { title: string; priority: string; status: string; project_id: string }[]
    >`
      select title, priority, status, project_id from tasks where id = ${id}`;
    return row;
  });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9971', 'sim')`);
});

beforeEach(async () => {
  for (const table of [
    "suggestions",
    "suggestion_scans",
    "agent_runs",
    "tasks",
    "projects",
    "user_settings",
  ]) {
    await as((tx) => tx`delete from ${tx(table)}`);
  }
});

afterAll(async () => {
  await sql.end();
});

describe("owner decisions", () => {
  it("accepting an inactive project adds a task for today in that project", async () => {
    const projectId = await seedProject("Garden shed", 20);
    await runScan(deps());
    const { id: suggestionId, action } = await onlySuggestion();
    expect(action).toBe("Adds a task to choose the project's next step");

    const { status, taskId } = await decide(suggestionId, "accept");

    expect(status).toBe("accepted");
    if (taskId === null) throw new Error("Expected a task");
    expect(await taskRow(taskId)).toMatchObject({
      title: 'Choose the next step for "Garden shed"',
      project_id: projectId,
      status: "planned",
    });
    expect(await open()).toEqual([]);
    await expect(decide(suggestionId, "accept")).rejects.toMatchObject({ status: 409 });
  });

  it("accepting a deadline at risk makes that task high priority and plans it", async () => {
    const id = await seedTask("Pay invoice", 1);
    await runScan(deps());
    const { taskId } = await decide((await onlySuggestion()).id, "accept");
    expect(taskId).toBe(id);
    expect(await taskRow(id)).toMatchObject({ priority: "high", status: "planned" });
  });

  it("an accepted deadline stays accepted on the next scan", async () => {
    await seedTask("File taxes", 1);
    await runScan(deps());
    await decide((await onlySuggestion()).id, "accept");
    await runScan(deps());
    expect(await open()).toEqual([]);
    const [row] = await as((tx) => tx<{ status: string }[]>`select status from suggestions`);
    expect(row?.status).toBe("accepted");
  });

  it("a stored row that breaks the contract is left out instead of failing the list", async () => {
    await seedTask("Order parts", 1);
    await seedTask("Fix gate", 1);
    await runScan(deps());
    await as(
      (tx) => tx`update suggestions set evidence = jsonb_build_array(jsonb_build_object(
        'label', repeat('x', 400), 'detail', '', 'href', 'javascript:alert(1)', 'external', true))
        where title like '%Order parts%'`,
    );
    expect((await open()).map(({ title }) => title)).toEqual(['"Fix gate" is due tomorrow']);
  });

  it("a muted subject stays quiet when its facts change, until unmuted", async () => {
    const id = await seedTask("Book venue", 1);
    await runScan(deps());
    await decide((await onlySuggestion()).id, "mute");
    await as((tx) => tx`update tasks set due_date = ${isoDay(0)} where id = ${id}`);
    await runScan(deps());
    expect(await open()).toEqual([]);
    const [muted] = await as((tx) => listSuggestions(tx, { status: "muted" }));
    if (muted === undefined) throw new Error("Expected a muted suggestion");

    await decide(muted.id, "unmute");
    await runScan(deps());
    expect((await open()).map(({ title }) => title)).toEqual(['"Book venue" is due today']);
  });

  it("a dismissal hides the suggestion until the facts change", async () => {
    await seedTask("Renew passport", 1);
    await runScan(deps());
    const { status } = await decide((await onlySuggestion()).id, "dismiss");
    expect(status).toBe("dismissed");
    await runScan(deps());
    expect(await open()).toEqual([]);
  });

  it("an unknown suggestion is not found", async () => {
    await expect(decide(uuidv7(), "dismiss")).rejects.toMatchObject({ status: 404 });
  });
});

describe("autonomy levels", () => {
  it("suggest only, the default, changes nothing on its own", async () => {
    const id = await seedTask("Call plumber", 1);
    const { acted } = await runScan(deps());
    expect(acted).toBe(0);
    expect(await taskRow(id)).toMatchObject({ priority: "low" });
    expect(await open()).toHaveLength(1);
  });

  it("act on low-risk items accepts at most three per scan, as Sage", async () => {
    await as((tx) => setAutonomy(tx, { userId: owner, level: "act_low_risk" }));
    for (const day of [0, 1, 1, 2]) await seedTask(`Due in ${String(day)}`, day);

    const { acted } = await runScan(deps());

    expect(acted).toBe(3);
    const rows = await as(
      (tx) => tx<{ acted_by: string; task_id: string | null }[]>`
        select acted_by, task_id from suggestions where status = 'accepted'`,
    );
    expect(rows).toHaveLength(3);
    expect(rows.every(({ acted_by, task_id }) => acted_by === "sage" && task_id !== null)).toBe(
      true,
    );
    expect(await open()).toHaveLength(1);
  });

  it("a retried attempt of a finished scan does not act again", async () => {
    await as((tx) => setAutonomy(tx, { userId: owner, level: "act_low_risk" }));
    for (const day of [0, 1, 1, 2, 2]) await seedTask(`Due in ${String(day)}`, day);
    const [scan] = await as(
      (tx) => tx<{ id: string }[]>`
        insert into suggestion_scans (id, user_id, scan_date)
        values (${uuidv7()}, ${owner}, ${isoDay(0)}) returning id`,
    );
    if (scan === undefined) throw new Error("Expected a scan row");

    expect((await runScan(deps(), scan.id)).acted).toBe(3);
    expect((await runScan(deps(), scan.id)).acted).toBe(0);
    expect(await open()).toHaveLength(2);
  });

  it("the owner's decision made during a scan wins over Sage's", async () => {
    await as((tx) => setAutonomy(tx, { userId: owner, level: "act_low_risk" }));
    await seedTask("Water plants", 1);
    await runScan(deps());
    const [row] = await as((tx) => tx<{ id: string }[]>`select id from suggestions`);
    if (row === undefined) throw new Error("Expected a suggestion");
    await as((tx) => tx`update suggestions set status = 'open', acted_by = null, task_id = null`);

    // The owner is deciding (holds the row) when a scan starts; the scan acts after that decision.
    const owners = as(async (tx) => {
      await tx`select id from suggestions where id = ${row.id} for update`;
      await new Promise((resolve) => setTimeout(resolve, 300));
      await tx`update suggestions set status = 'dismissed' where id = ${row.id}`;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const { acted } = await runScan(deps());
    await owners;

    expect(acted).toBe(0);
    const [after] = await as(
      (tx) => tx<{ status: string; acted_by: string | null }[]>`
        select status, acted_by from suggestions`,
    );
    expect(after).toEqual({ status: "dismissed", acted_by: null });
  });

  it("never approves a pending sensitive action, whatever the level", async () => {
    await as((tx) => setAutonomy(tx, { userId: owner, level: "act_low_risk" }));
    const runId = uuidv7();
    await as(async (tx) => {
      await tx`insert into agent_runs (id, user_id) values (${runId}, ${owner})`;
      await tx`
        insert into approval_requests
          (id, user_id, run_id, tool_id, target, input, action_hash, risk, expires_at)
        values (${uuidv7()}, ${owner}, ${runId}, 'gmail.send', 'ana@example.test',
          ${tx.json({ to: "ana@example.test" })}, ${Buffer.alloc(32, 1)}, 'sensitive',
          ${new Date(Date.now() + DAY_MS)})`;
    });
    await seedTask("Send contract", 0);

    const { acted } = await runScan(deps());

    expect(acted).toBe(1);
    const approvals = await as(
      (tx) => tx<{ status: string }[]>`select status from approval_requests`,
    );
    expect(approvals.map(({ status }) => status)).toEqual(["pending"]);
  });
});
