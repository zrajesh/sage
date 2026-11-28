import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMigrations } from "@/server/platform/db/migrate";
import { createPostgresLedger } from "@/server/platform/llm/quota-ledger-postgres";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const now = new Date("2026-03-10T08:00:00Z");
const ledger = createPostgresLedger(sql, () => now);
const limits = { requestsPerDay: 5, tokensPerDay: 1000 };

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate quota_ledger`;
});
afterAll(async () => {
  await sql.end();
});

const reserve = (routeKey: string, estimatedTokens = 100) =>
  ledger.reserve({ routeKey, limits, estimatedTokens, priority: "interactive" });

describe("postgres quota ledger", () => {
  it("never overshoots the request limit under concurrent reservations", async () => {
    const outcomes = await Promise.all(Array.from({ length: 20 }, () => reserve("race")));
    const granted = outcomes.filter((outcome) => "reservation" in outcome);
    expect(granted).toHaveLength(5);
  });

  it("returns the next UTC midnight as the reset time when exhausted", async () => {
    const outcome = await reserve("race");
    expect(outcome).toEqual({ resetAt: new Date("2026-03-11T00:00:00Z") });
  });

  it("gives quota back on release", async () => {
    const first = await reserve("release", 900);
    expect("reservation" in first).toBe(true);
    expect("resetAt" in (await reserve("release", 900))).toBe(true);
    if ("reservation" in first) {
      await ledger.release(first.reservation);
    }
    expect("reservation" in (await reserve("release", 900))).toBe(true);
  });

  it("replaces the estimate with actual usage on settle", async () => {
    const first = await reserve("settle", 900);
    if ("reservation" in first) {
      await ledger.settle(first.reservation, 100);
    }
    expect("reservation" in (await reserve("settle", 800))).toBe(true);
  });

  it("keeps routes independent", async () => {
    expect("reservation" in (await reserve("other-route"))).toBe(true);
  });
});
