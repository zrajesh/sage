import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { evalCaseSchema } from "@/server/agent/eval-harness";
import { runLiveEvaluation, smokeCases, SMOKE_CASE_LIMIT } from "@/server/agent/live-eval";
import { runMigrations } from "@/server/platform/db/migrate";
import { createMemoryLedger, type QuotaLedger } from "@/server/platform/llm/quota-ledger";
import { readLatestMeasurements } from "@/server/platform/llm/route-measurements";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";
import { createSimulatedModel } from "@/server/platform/llm/simulated-model";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const cases = z
  .array(evalCaseSchema)
  .parse(JSON.parse(readFileSync(join("evals", "cases", "phase1.json"), "utf8")));
const standard = DEFAULT_ROUTES.filter(({ tiers }) => tiers.includes("standard"));
const [answering] = standard;
if (answering === undefined) throw new Error("a standard route");

const plainModel = createSimulatedModel({ id: "live" });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
});
beforeEach(async () => {
  await sql`delete from eval_runs`;
});
afterAll(async () => {
  await sql`delete from eval_runs`;
  await sql.end();
});

describe("live evaluation runner", () => {
  it("picks at most the smoke limit and never a case that scripts a provider failure", () => {
    const chosen = smokeCases(cases);
    expect(chosen.length).toBeLessThanOrEqual(SMOKE_CASE_LIMIT);
    expect(chosen.length).toBeGreaterThan(0);
    const kinds = chosen.flatMap(({ script }) => script.map(({ kind }) => kind));
    expect(kinds.filter((kind) => ["rate_limit", "timeout", "error"].includes(kind))).toEqual([]);
  });

  it("scores the smoke set on every standard route with a provider and feeds the ranking", async () => {
    const runId = await runLiveEvaluation({
      sql,
      kind: "smoke",
      cases,
      routes: DEFAULT_ROUTES,
      providerFor: (route) => (route === answering ? plainModel : undefined),
      ledger: createMemoryLedger(),
      startedBy: null,
    });
    const smoke = smokeCases(cases);
    const [run] = await sql<{ status: string; caseCount: number }[]>`
      select status, case_count as "caseCount" from eval_runs where id = ${runId}`;
    expect(run).toEqual({ status: "completed", caseCount: smoke.length });
    const measured = await readLatestMeasurements(sql);
    expect(measured.map(({ routeKey, tier, cases: count }) => [routeKey, tier, count])).toEqual([
      [answering.key, "standard", smoke.length],
    ]);
    // A model that only ever answers in text cannot pass the cases that need tools.
    const [only] = measured;
    expect(only?.passRate).toBeGreaterThan(0);
    expect(only?.passRate).toBeLessThan(1);
  });

  it("closes the run as failed when scoring stops part way", async () => {
    const broken: QuotaLedger = {
      reserve: () => Promise.reject(new Error("ledger down")),
      settle: () => Promise.resolve(),
      release: () => Promise.resolve(),
    };
    await expect(
      runLiveEvaluation({
        sql,
        kind: "smoke",
        cases,
        routes: DEFAULT_ROUTES,
        providerFor: () => plainModel,
        ledger: broken,
        startedBy: null,
      }),
    ).rejects.toThrow("ledger down");
    const runs = await sql<{ status: string }[]>`select status from eval_runs`;
    expect(runs).toEqual([{ status: "failed" }]);
    expect(await readLatestMeasurements(sql)).toEqual([]);
  });
});
