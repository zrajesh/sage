/**
 * Weekly research monitors on real Postgres (task 6.1, RSH-5, ADR-069): starting research with
 * "check again every week" makes one active weekly automation at the owner's weekday and minute in
 * their time zone, a replayed start makes no second one, and a run of that automation starts a new
 * research run on the same topic in the run's transaction.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");
// The test runs the automation itself; no background dispatcher picks up the queued work.
vi.mock("@/workflows/dispatcher", () => ({ kickDispatcher: () => undefined }));

const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");
const { route } = await import("@/server/platform/http/handler");
const { startResearchResponse } = await import("@/server/modules/research/endpoints");
const { listResearch } = await import("@/server/modules/research/service");
const { runOccurrence } = await import("@/server/modules/automations/service");
const { getAutomation } = await import("@/server/modules/automations/manage");
const { runAutomationAction } = await import("@/workflows/automation-run");

const APP_URL = "http://localhost:3000";
const ZONE = "Asia/Kolkata";
const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);

type Definition = { id: string; name: string; status: string; trigger: unknown; action: unknown };
type PlannedRun = { id: string; scheduled_for: Date };

async function start(body: object, key = uuidv7()) {
  const request = new Request(`${APP_URL}/api/v1/research`, {
    method: "POST",
    headers: { origin: APP_URL, "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify(body),
  });
  const response = await route((r) => startResearchResponse({ request: r, userId: owner }))(
    request,
  );
  const { id } = z.object({ id: z.string() }).parse(await response.json());
  return { status: response.status, id };
}

const definitions = () =>
  as(
    (tx) => tx<Definition[]>`select id, name, status, trigger, action from automation_definitions`,
  );

const plannedRuns = (automationId: string) =>
  as(
    (tx) => tx<PlannedRun[]>`
      select id, scheduled_for from automation_runs
      where automation_id = ${automationId} and status = 'scheduled'`,
  );

/** The weekday (0 is Sunday) and "HH:MM" in the test zone at `instant`. */
function slotIn(instant: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(part("weekday"));
  return { day, time: `${part("hour")}:${part("minute")}` };
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as(async (tx) => {
    await tx`insert into users (id, github_id, login) values (${owner}, '9801', 'sim')`;
    await tx`insert into user_profiles (user_id, time_zone) values (${owner}, ${ZONE})`;
  });
});

afterAll(async () => {
  await sql.end();
});

describe("weekly research monitors", () => {
  it("makes no monitor when the owner did not ask for one", async () => {
    const { status } = await start({ topic: "Solar panel prices", depth: "quick" });
    expect(status).toBe(201);
    expect(await definitions()).toHaveLength(0);
  });

  it("makes one active weekly monitor at the owner's weekday and minute, even when replayed", async () => {
    const before = new Date();
    const key = uuidv7();
    const body = { topic: "Heat pump efficiency", depth: "standard", monitorWeekly: true };
    const first = await start(body, key);
    const replay = await start(body, key);
    const after = new Date();
    expect(first.status).toBe(201);
    expect(replay).toEqual(first);

    const monitors = await definitions();
    expect(monitors).toHaveLength(1);
    const [monitor] = monitors;
    if (monitor === undefined) throw new Error("no monitor");
    const { id, name, status, action, trigger } = monitor;
    expect(name).toBe("Watch: Heat pump efficiency");
    expect(status).toBe("active");
    expect(action).toEqual({
      type: "research",
      topic: "Heat pump efficiency",
      depth: "standard",
    });
    const expected = [slotIn(before), slotIn(after)].map(({ day, time }) => ({
      type: "schedule",
      schedule: { frequency: "weekly", time, days: [day] },
    }));
    expect(expected).toContainEqual(trigger);

    // The minute it was made has passed, so the first repeat is a week later.
    const runs = await plannedRuns(id);
    expect(runs.length).toBeLessThanOrEqual(1);
    const detail = await as((tx) => getAutomation(tx, { id, now: after }));
    const { nextRuns, estimate, actionPreview } = detail;
    const nextRun = new Date(nextRuns[0] ?? "").getTime();
    const weekMs = 7 * 86_400_000;
    expect(nextRun - before.getTime()).toBeGreaterThan(weekMs - 61_000);
    expect(nextRun - after.getTime()).toBeLessThanOrEqual(weekMs);
    expect(estimate.modelTokensPerRun).toBeGreaterThan(0);
    expect(actionPreview).toBe(
      "Researches “Heat pump efficiency” (standard) and files the report in Knowledge.",
    );
  });

  it("starts a new research run on the same topic when the monitor runs", async () => {
    const [monitor] = await definitions();
    const automationId = monitor?.id ?? "";
    const runId = uuidv7();
    await as(
      (tx) => tx`
        insert into automation_runs (id, user_id, automation_id, reason, scheduled_for)
        values (${runId}, ${owner}, ${automationId}, 'manual', now())`,
    );
    const outcome = await as((tx) =>
      runOccurrence(tx, { userId: owner, runId, runAction: runAutomationAction }),
    );
    expect(outcome).toBe("completed");

    const [run] = await as(
      (tx) => tx<{ result_id: string | null }[]>`
        select result_id from automation_runs where id = ${runId}`,
    );
    const { items: runs } = await as((tx) => listResearch(tx, { limit: 25, position: undefined }));
    const started = runs.find(({ id }) => id === run?.result_id);
    expect(started).toMatchObject({ topic: "Heat pump efficiency", depth: "standard" });
    expect(started?.monitorWeekly).toBe(false);
    const queued = await as(
      (tx) => tx<{ count: number }[]>`
        select count(*)::int as count from workflow_records
        where kind = 'research_run' and subject_id = ${run?.result_id ?? ""}`,
    );
    expect(queued[0]?.count).toBe(1);
    // Starting a run never makes another monitor.
    expect(await definitions()).toHaveLength(1);
  });
});
