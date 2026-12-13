/** Adding a memory: duplicates (MEM-5), validity dates and daily expiry (MEM-6). */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");

const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");
const { route } = await import("@/server/platform/http/handler");
const { addMemory, expireDueForOwners, listMemories, memoryContext } =
  await import("@/server/modules/memory/service");
const { createMemoryResponse } = await import("@/server/modules/memory/endpoints");
const { createMemoryResultSchema } = await import("@/contracts/memory");

const APP_URL = "http://localhost:3000";
const DAY_MS = 86_400_000;
const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const as = <T>(userId: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, userId, work);

async function post(userId: string, body: unknown): Promise<Response> {
  const request = new Request(`${APP_URL}/api/v1/memories`, {
    method: "POST",
    headers: { origin: APP_URL, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return await route((r) => createMemoryResponse({ request: r, userId }))(request);
}

async function statusOf(id: string): Promise<string | undefined> {
  const rows = await as(
    owner,
    (tx) => tx<{ status: string }[]>`
    select status from memories where id = ${id}`,
  );
  return rows[0]?.status;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9301"],
    [stranger, "9302"],
  ] as const) {
    await as(
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("adding a memory", () => {
  it("returns the existing memory instead of a second copy of the same words", async () => {
    const first = await post(owner, { content: "Walks the dog at seven", memoryType: "episodic" });
    expect(first.status).toBe(201);
    const { id, outcome } = createMemoryResultSchema.parse(await first.json());
    expect(outcome).toBe("created");

    const again = await post(owner, {
      content: "  walks the DOG   at seven ",
      memoryType: "semantic",
    });
    expect(again.status).toBe(200);
    expect(createMemoryResultSchema.parse(await again.json())).toEqual({
      id,
      outcome: "duplicate",
    });
    const listed = await as(owner, (tx) => listMemories(tx));
    expect(listed.filter(({ content }) => /dog/i.test(content))).toHaveLength(1);
  });

  it("keeps duplicates per owner: another owner's same words are a new memory", async () => {
    const theirs = await as(stranger, (tx) =>
      addMemory(tx, {
        userId: stranger,
        content: "Walks the dog at seven",
        memoryType: "semantic",
      }),
    );
    expect(theirs.outcome).toBe("created");
  });

  it("stores validity dates and uses a memory only inside them", async () => {
    const now = Date.now();
    const future = await post(owner, {
      content: "Is on holiday next month",
      validFrom: new Date(now + 10 * DAY_MS).toISOString(),
      validUntil: new Date(now + 20 * DAY_MS).toISOString(),
    });
    expect(future.status).toBe(201);
    const { id } = createMemoryResultSchema.parse(await future.json());
    const rows = await as(
      owner,
      (tx) => tx<{ valid_from: Date; valid_until: Date }[]>`
      select valid_from, valid_until from memories where id = ${id}`,
    );
    expect(rows[0]?.valid_until.getTime()).toBeGreaterThan(rows[0]?.valid_from.getTime() ?? 0);
    expect(await as(owner, (tx) => memoryContext(tx))).not.toContain("holiday");
  });

  it("refuses dates out of order", async () => {
    const now = Date.now();
    const response = await post(owner, {
      content: "Backwards dates",
      validFrom: new Date(now + DAY_MS).toISOString(),
      validUntil: new Date(now).toISOString(),
    });
    expect(response.status).toBe(400);
  });

  it("expires memories past their last day on the daily run, for every owner", async () => {
    const past = (
      await as(owner, (tx) =>
        addMemory(tx, {
          userId: owner,
          content: "Was staying at the lake house",
          memoryType: "episodic",
          validUntil: new Date(Date.now() - DAY_MS),
        }),
      )
    ).id;
    const kept = (
      await as(owner, (tx) =>
        addMemory(tx, { userId: owner, content: "Likes green tea", memoryType: "profile" }),
      )
    ).id;
    expect(await as(owner, (tx) => memoryContext(tx))).not.toContain("lake house");

    expect(await expireDueForOwners(sql)).toBeGreaterThanOrEqual(1);
    expect(await statusOf(past)).toBe("expired");
    expect(await statusOf(kept)).toBe("active");
    expect(await expireDueForOwners(sql)).toBe(0);
  });
});
