import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");
// The queued work is run by the workflow tests; here nothing runs it in the background.
vi.mock("@/workflows/dispatcher", () => ({ kickDispatcher: () => undefined }));

const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");
const { route } = await import("@/server/platform/http/handler");
const { startSmokeEvaluationResponse } = await import("@/server/modules/monitoring/endpoints");

const APP_URL = "http://localhost:3000";
const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();

function post(kind: "form" | "json", origin = APP_URL): Promise<Response> {
  const request = new Request(`${APP_URL}/api/v1/monitoring/evaluations`, {
    method: "POST",
    headers: {
      origin,
      "content-type": kind === "form" ? "application/x-www-form-urlencoded" : "application/json",
    },
    body: kind === "form" ? "" : "{}",
  });
  return route(() => startSmokeEvaluationResponse({ request, userId: owner }))(request);
}

async function clean() {
  await sql`delete from eval_runs`;
  await withOwner(sql, owner, (tx) => tx`delete from workflow_records`);
  await sql`delete from rate_limit_buckets where bucket = ${`evaluation:start:${owner}`}`;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '7402', 'sim-7402')`,
  );
});
beforeEach(clean);
afterAll(async () => {
  await clean();
  await sql`delete from users where id = ${owner}`;
  await sql.end();
});

describe("POST /api/v1/monitoring/evaluations", () => {
  it("sends the screen's form back to the screen with the outcome", async () => {
    const { status, headers } = await post("form");
    expect(status).toBe(303);
    expect(headers.get("location")).toBe("/monitoring?evaluation=queued#evaluation");
    const { status: again, headers: againHeaders } = await post("form");
    expect(again).toBe(303);
    expect(againHeaders.get("location")).toBe("/monitoring?evaluation=running#evaluation");
  });

  it("answers JSON clients with the run ID, and 409 while one runs", async () => {
    const first = await post("json");
    expect(first.status).toBe(202);
    const { runId } = z.object({ runId: z.uuid() }).parse(await first.json());
    const [run] = await sql`select kind, status from eval_runs where id = ${runId}`;
    expect(run).toEqual({ kind: "smoke", status: "running" });
    const second = await post("json");
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: { code: "evaluation_running" } });
  });

  it("refuses another site's form without opening a run", async () => {
    const response = await post("form", "https://elsewhere.example");
    expect(response.status).toBe(403);
    const [{ count } = { count: -1 }] = await sql<{ count: number }[]>`
      select count(*)::int as count from eval_runs`;
    expect(count).toBe(0);
  });

  it("limits how often evaluations can be started", async () => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      await post("form");
      await sql`update eval_runs set status = 'completed', finished_at = now()`;
    }
    const limited = await post("form");
    expect(limited.headers.get("location")).toBe("/monitoring?evaluation=limited#evaluation");
  });
});
