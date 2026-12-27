import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { quotaTodaySchema } from "@/contracts/quota";
import { readQuotaToday } from "@/server/modules/monitoring/quota-today";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { windowStartOf } from "@/server/platform/llm/quota-ledger";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const now = new Date("2026-12-27T15:30:00.000Z");

async function spend(routeKey: string, requests: number, tokens: number): Promise<void> {
  await sql`insert into quota_ledger (id, provider, model, window_kind, window_start,
      requests_reserved, requests_used, tokens_reserved, tokens_used)
    values (${uuidv7()}, ${routeKey}, '', 'day', ${windowStartOf(now)}, 0, ${requests}, 0, ${tokens})`;
}

/** Spends every standard-tier route down to the given share of its tokens. */
async function spendStandardRoutes(share: number): Promise<void> {
  for (const { key, tiers, limits } of DEFAULT_ROUTES) {
    if (tiers.includes("standard")) await spend(key, 0, Math.round(limits.tokensPerDay * share));
  }
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, github] of [
    [owner, "9501"],
    [stranger, "9502"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into user_profiles (user_id, time_zone) values (${owner}, 'Asia/Kolkata')`,
  );
});
beforeEach(async () => {
  await sql`delete from quota_ledger where window_start = ${windowStartOf(now)}`;
});
afterAll(async () => {
  await sql`delete from users where id in (${owner}, ${stranger})`;
  await sql`delete from quota_ledger where window_start = ${windowStartOf(now)}`;
  await sql.end();
});

describe("quota today", () => {
  it("starts with nothing used, every route listed, resets at the next UTC midnight", async () => {
    const { timeZone, resetsAt, replyShareUsed, routes } = quotaTodaySchema.parse(
      await readQuotaToday(sql, { userId: owner, now }),
    );
    expect(timeZone).toBe("Asia/Kolkata");
    expect(resetsAt).toBe("2026-12-28T00:00:00.000Z");
    expect(replyShareUsed).toBe(0);
    expect(routes.map(({ routeKey }) => routeKey)).toEqual(
      DEFAULT_ROUTES.toSorted((a, b) => a.order - b.order).map(({ key }) => key),
    );
    expect(routes.every(({ requests, tokens }) => requests.used + tokens.used === 0)).toBe(true);
  });

  it("counts use per route, and reply quota follows the route with the most room", async () => {
    await spend("groq-large", 40, 150_000);
    const partly = await readQuotaToday(sql, { userId: owner, now });
    const large = partly.routes.find(({ routeKey }) => routeKey === "groq-large");
    expect(large).toMatchObject({ requests: { used: 40 }, tokens: { used: 150_000 } });
    // Other standard routes still have all their room.
    expect(partly).toMatchObject({ replyShareUsed: 0 });

    await sql`delete from quota_ledger where window_start = ${windowStartOf(now)}`;
    await spendStandardRoutes(0.95);
    const nearly = await readQuotaToday(sql, { userId: owner, now });
    expect(nearly.replyShareUsed).toBeCloseTo(0.95, 2);
  });

  it("falls back to UTC for an owner without a profile and ignores other days", async () => {
    await sql`insert into quota_ledger (id, provider, model, window_kind, window_start,
        requests_reserved, requests_used, tokens_reserved, tokens_used)
      values (${uuidv7()}, 'groq-large', '', 'day', ${windowStartOf(new Date("2026-12-26T12:00:00Z"))}, 0, 999, 0, 199000)
      on conflict do nothing`;
    const { timeZone, routes } = await readQuotaToday(sql, { userId: stranger, now });
    expect(timeZone).toBe("UTC");
    expect(routes.find(({ routeKey }) => routeKey === "groq-large")).toMatchObject({
      requests: { used: 0 },
    });
    await sql`delete from quota_ledger where window_start = ${windowStartOf(new Date("2026-12-26T12:00:00Z"))}`;
  });
});
