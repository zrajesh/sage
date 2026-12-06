/**
 * Start limits for research and shopping on real Postgres (phase 6 audit B7): only a new start
 * counts towards the hourly limit, so replaying a submit with the same Idempotency-Key is free and
 * still answers after the limit is reached, while the eleventh new start in the hour is refused.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");
// No background dispatcher picks up the queued runs.
vi.mock("@/workflows/dispatcher", () => ({ kickDispatcher: () => undefined }));

const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");
const { route } = await import("@/server/platform/http/handler");
const { startResearchResponse } = await import("@/server/modules/research/endpoints");
const { startShoppingResponse } = await import("@/server/modules/shopping/endpoints");

const APP_URL = "http://localhost:3000";
const LIMIT = 10;
const sql = postgres(TEST_DATABASE_URL, { max: 4 });

type Starter = typeof startResearchResponse;

const KINDS: readonly { name: string; path: string; respond: Starter; body: object }[] = [
  { name: "research", path: "research", respond: startResearchResponse, body: { topic: "tea" } },
  {
    name: "shopping",
    path: "shopping",
    respond: startShoppingResponse,
    body: { request: "kettle" },
  },
];

async function newOwner(): Promise<string> {
  const owner = uuidv7();
  const githubId = String(Math.floor(Math.random() * 1e9) + 1e9);
  await withOwner(sql, owner, async (tx) => {
    await tx`insert into users (id, github_id, login) values (${owner}, ${githubId}, 'sim')`;
  });
  return owner;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
});

afterAll(async () => {
  await sql.end();
});

describe.each(KINDS)("$name start limit", ({ path, respond, body }) => {
  it("counts new starts only, so a replayed submit still answers", async () => {
    const owner = await newOwner();
    const start = (key: string) =>
      route((request) => respond({ request, userId: owner }))(
        new Request(`${APP_URL}/api/v1/${path}`, {
          method: "POST",
          headers: { origin: APP_URL, "content-type": "application/json", "idempotency-key": key },
          body: JSON.stringify(body),
        }),
      );
    const key = uuidv7();
    const first = await start(key);
    expect(first.status).toBe(201);
    const firstBody: unknown = await first.json();
    for (let replay = 0; replay < LIMIT + 2; replay += 1) {
      const again = await start(key);
      expect(again.status).toBe(201);
      expect(await again.json()).toEqual(firstBody);
    }
    for (let count = 1; count < LIMIT; count += 1) {
      expect((await start(uuidv7())).status).toBe(201);
    }
    expect((await start(uuidv7())).status).toBe(429);
    // After the limit, replaying the first submit still returns its run.
    expect((await start(key)).status).toBe(201);
  });
});
