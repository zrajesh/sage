import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiError } from "@/server/platform/http/api-error";
import {
  beginIdempotent,
  completeIdempotent,
  hashRequest,
} from "@/server/platform/http/idempotency";
import { consumeRateLimit } from "@/server/platform/http/rate-limit";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const other = uuidv7();

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await sql`truncate rate_limit_buckets`;
  for (const [id, github] of [
    [owner, "7001"],
    [other, "7002"],
  ] as const) {
    await withOwner(
      sql,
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

describe("rate limit", () => {
  const now = new Date("2026-03-10T08:00:10Z");

  it("allows up to the limit and then blocks with a retry-after to the window end", async () => {
    const results = [];
    for (let call = 0; call < 4; call += 1) {
      results.push(
        await consumeRateLimit(sql, { bucket: "writes:a", limit: 3, windowSeconds: 60, now }),
      );
    }
    expect(results.map(({ isAllowed }) => isAllowed)).toEqual([true, true, true, false]);
    expect(results[3]?.retryAfterSeconds).toBe(50);
  });

  it("counts concurrent calls exactly", async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, () =>
        consumeRateLimit(sql, { bucket: "writes:race", limit: 10, windowSeconds: 60, now }),
      ),
    );
    expect(results.filter(({ isAllowed }) => isAllowed)).toHaveLength(10);
  });

  it("starts a fresh count in the next window", async () => {
    const later = new Date(now.getTime() + 60_000);
    expect(
      (await consumeRateLimit(sql, { bucket: "writes:a", limit: 3, windowSeconds: 60, now: later }))
        .isAllowed,
    ).toBe(true);
  });
});

describe("idempotency", () => {
  const hash = hashRequest(["POST", "/tasks", "{}"]);

  it("lets the first request proceed and replays its stored response", async () => {
    const input = { userId: owner, key: "key-1", requestHash: hash };
    expect(await withOwner(sql, owner, (tx) => beginIdempotent(tx, input))).toEqual({
      kind: "proceed",
    });
    await withOwner(sql, owner, (tx) =>
      completeIdempotent(tx, { ...input, statusCode: 201, response: { id: "t1" } }),
    );
    expect(await withOwner(sql, owner, (tx) => beginIdempotent(tx, input))).toEqual({
      kind: "replay",
      statusCode: 201,
      response: { id: "t1" },
    });
  });

  it("returns 409 when the same key arrives with different content", async () => {
    const attempt = withOwner(sql, owner, (tx) =>
      beginIdempotent(tx, { userId: owner, key: "key-1", requestHash: "different" }),
    );
    await expect(attempt).rejects.toBeInstanceOf(ApiError);
    await expect(attempt).rejects.toMatchObject({ status: 409, code: "idempotency_conflict" });
  });

  it("returns 409 while the first request is still running", async () => {
    const input = { userId: owner, key: "key-2", requestHash: hash };
    await withOwner(sql, owner, (tx) => beginIdempotent(tx, input));
    await expect(withOwner(sql, owner, (tx) => beginIdempotent(tx, input))).rejects.toMatchObject({
      code: "request_in_progress",
    });
  });

  it("does not share keys between owners", async () => {
    const input = { userId: other, key: "key-1", requestHash: "unrelated" };
    expect(await withOwner(sql, other, (tx) => beginIdempotent(tx, input))).toEqual({
      kind: "proceed",
    });
  });

  it("treats an expired key as new", async () => {
    const input = { userId: owner, key: "key-3", requestHash: hash };
    await withOwner(sql, owner, (tx) => beginIdempotent(tx, input));
    await withOwner(
      sql,
      owner,
      (tx) =>
        tx`update idempotency_keys set expires_at = now() - interval '1 minute' where key = 'key-3'`,
    );
    expect(await withOwner(sql, owner, (tx) => beginIdempotent(tx, input))).toEqual({
      kind: "proceed",
    });
  });
});
