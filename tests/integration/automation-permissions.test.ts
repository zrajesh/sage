import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutomationBodySchema, type CreateAutomationBody } from "@/contracts/automations";
import { type AutomationPermission } from "@/contracts/automation-permissions";
import {
  createAutomation,
  getAutomation,
  setAutomationStatus,
  startManualRun,
  updateAutomation,
} from "@/server/modules/automations/manage";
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
const TITLE = "Synthetic permitted work";
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

const body = (permissions: AutomationPermission[]): CreateAutomationBody => ({
  name: "Permitted work",
  trigger: { type: "schedule", schedule: { frequency: "daily", time: "07:00" } },
  action: { type: "create_task", title: TITLE },
  permissions,
});

const draft = (permissions: AutomationPermission[]) =>
  as(owner, (tx) => createAutomation(tx, { userId: owner, body: body(permissions) }));

const activate = (id: string, user = owner) =>
  as(user, (tx) => setAutomationStatus(tx, { userId: user, id, status: "active" }));

const detailOf = (id: string) => as(owner, (tx) => getAutomation(tx, { id, now: new Date() }));

/** Turns a permission off behind the editor's back, as a stale active row would have it. */
const revokeAll = (id: string) =>
  as(
    owner,
    (tx) => tx`update automation_definitions set permissions = '[]'::jsonb where id = ${id}`,
  );

const plannedRun = async (id: string): Promise<string> => {
  const rows = await as(
    owner,
    (tx) => tx<{ id: string }[]>`
      select id from automation_runs where automation_id = ${id} and reason = 'schedule'
      order by scheduled_for limit 1`,
  );
  return rows[0]?.id ?? "";
};

const wake = (runId: string) =>
  as(owner, (tx) => runOccurrence(tx, { userId: owner, runId, runAction: runAutomationAction }));

const outcomeOf = async (runId: string) => {
  const rows = await as(
    owner,
    (tx) => tx<{ status: string; outcome_code: string | null }[]>`
      select status, outcome_code from automation_runs where id = ${runId}`,
  );
  return rows[0];
};

const madeTasks = async () => {
  const rows = await as(
    owner,
    (tx) =>
      tx<{ count: number }[]>`select count(*)::int as count from tasks where title = ${TITLE}`,
  );
  return rows[0]?.count ?? 0;
};

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, gid] of [
    [owner, "9831"],
    [other, "9832"],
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
      await tx`delete from tasks`;
    });
  }
});
afterAll(async () => {
  await as(owner, (tx) => tx`delete from users where id = ${owner}`);
  await as(other, (tx) => tx`delete from users where id = ${other}`);
  await sql.end();
});

describe("automation required permissions (AUT-2, ADR-119)", () => {
  it("shows what the trigger and action need and refuses activation until they are on", async () => {
    const id = await draft([]);
    expect(await detailOf(id)).toMatchObject({
      requiredPermissions: ["create_tasks"],
      permissions: [],
    });
    await expect(activate(id)).rejects.toMatchObject({
      status: 409,
      code: "permission_required",
      message: "Turn on the permissions this automation needs first: Create tasks.",
    });
    expect((await detailOf(id)).status).toBe("draft");
    const mail = { type: "event", event: "important_mail" } as const;
    await as(owner, (tx) => updateAutomation(tx, { userId: owner, id, body: { trigger: mail } }));
    expect((await detailOf(id)).requiredPermissions).toEqual(["read_mail", "create_tasks"]);
    await as(owner, (tx) =>
      updateAutomation(tx, {
        userId: owner,
        id,
        body: { trigger: body([]).trigger, permissions: ["create_tasks"] },
      }),
    );
    await activate(id);
    expect(await detailOf(id)).toMatchObject({ status: "active", permissions: ["create_tasks"] });
  });

  it("refuses an edit that would leave an active automation without a permission it needs", async () => {
    const id = await draft(["create_tasks"]);
    await activate(id);
    const revoke = { permissions: [] };
    await expect(
      as(owner, (tx) => updateAutomation(tx, { userId: owner, id, body: revoke })),
    ).rejects.toMatchObject({ code: "permission_required" });
    const daily = { action: { type: "briefing", kind: "daily" } } as const;
    await expect(
      as(owner, (tx) => updateAutomation(tx, { userId: owner, id, body: daily })),
    ).rejects.toThrow(/Read your mail, Read your calendar\./);
    // Nothing of the refused edits was kept.
    expect(await detailOf(id)).toMatchObject({
      permissions: ["create_tasks"],
      action: { type: "create_task" },
    });
  });
});

describe("automation required permissions at run time (AUT-2, ADR-119)", () => {
  it("skips planned and manual runs whose permission is off, and acts once it is on", async () => {
    const id = await draft(["create_tasks"]);
    await activate(id);
    const runId = await plannedRun(id);
    await revokeAll(id);
    expect(await wake(runId)).toBe("skipped");
    expect((await outcomeOf(runId))?.outcome_code).toBe("permission_off");
    const manual = await as(owner, (tx) => startManualRun(tx, { userId: owner, id }));
    expect(await wake(manual)).toBe("skipped");
    expect((await outcomeOf(manual))?.outcome_code).toBe("permission_off");
    expect(await madeTasks()).toBe(0);
    await as(owner, (tx) =>
      updateAutomation(tx, { userId: owner, id, body: { permissions: ["create_tasks"] } }),
    );
    const again = await as(owner, (tx) => startManualRun(tx, { userId: owner, id }));
    expect(await wake(again)).toBe("completed");
    expect(await madeTasks()).toBe(1);
  });

  it("never activates or reads another owner's automation", async () => {
    const id = await draft(["create_tasks"]);
    await expect(activate(id, other)).rejects.toMatchObject({ status: 404 });
    expect((await detailOf(id)).status).toBe("draft");
  });

  it("refuses unknown permissions in the contract and oversized lists in the database", async () => {
    const parsed = createAutomationBodySchema.safeParse({
      ...body([]),
      permissions: ["send_money"],
    });
    expect(parsed.success).toBe(false);
    const id = await draft([]);
    const tooMany = Array.from({ length: 7 }, () => "create_tasks");
    await expect(
      as(
        owner,
        (tx) =>
          tx`update automation_definitions set permissions = ${tx.json(tooMany)} where id = ${id}`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
