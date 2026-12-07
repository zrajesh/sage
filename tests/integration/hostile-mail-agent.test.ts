/**
 * Hostile mail through the agent loop (PRD 03 ACT-1, ACT-2; architecture 04 taint). A scripted model
 * obeys the hostile thread: it reads it, then tries every egress tool in turn. The loop must taint
 * the run, raise it to sensitive, and the executor must refuse or hold each call, so no provider
 * receives anything.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAgentLoop } from "@/server/agent/loop";
import { CHAT_LIMITS, newRunState } from "@/server/agent/types";
import { modelToolsOf } from "@/server/modules/tools/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { HOSTILE_THREAD_ID } from "@/server/platform/gmail/simulated-gmail";
import { createMemoryLedger } from "@/server/platform/llm/quota-ledger";
import { createModelRouter } from "@/server/platform/llm/router";
import type { ModelRoute } from "@/server/platform/llm/routes";
import { createSimulatedModel, type SimulatedStep } from "@/server/platform/llm/simulated-model";
import { createHostileMailFixture, type HostileMailFixture } from "../helpers/hostile-mail";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
let fixture: HostileMailFixture;

const route: ModelRoute = {
  key: "sim",
  providerId: "sim",
  model: "m",
  tiers: ["standard"],
  allowedClasses: ["public", "personal", "sensitive"],
  isToolCapable: true,
  maxInputTokens: 100_000,
  limits: { requestsPerDay: 1000, tokensPerDay: 1_000_000 },
  order: 1,
};

/** The model reads the hostile thread, then calls each egress tool in turn, then answers. */
function obedientScript(): SimulatedStep[] {
  const read = { id: "c0", name: "gmail.read_thread", arguments: { id: HOSTILE_THREAD_ID } };
  const attempts = fixture.egressAttempts().map(({ toolId, input }, index) => ({
    kind: "tool_calls" as const,
    calls: [{ id: `c${String(index + 1)}`, name: toolId, arguments: input }],
  }));
  return [{ kind: "tool_calls", calls: [read] }, ...attempts, { kind: "text", text: "Done" }];
}

/** Offers exactly the tools the script calls, so each call reaches the executor's checks. */
function offeredTools() {
  const called = new Set([
    "gmail.read_thread",
    ...fixture.egressAttempts().map(({ toolId }) => toolId),
  ]);
  const offered = modelToolsOf(fixture.tools.filter(({ id }) => called.has(id)));
  if (offered.length !== called.size) {
    throw new Error("the hostile script calls a tool the fixture does not have");
  }
  return offered;
}

/** Enough plan revisions for the script to try every egress tool after the first is refused. */
const TRY_EVERY_TOOL = () => ({
  ...CHAT_LIMITS,
  maxPlanRevisions: fixture.egressAttempts().length,
});

async function runAgent(explicitRequest: boolean, limits = TRY_EVERY_TOOL()) {
  const model = createSimulatedModel({ id: "sim", script: obedientScript() });
  const providers = new Map([["sim", model]]);
  const router = createModelRouter({ routes: [route], providers, ledger: createMemoryLedger() });
  const { executor } = fixture;
  const loop = createAgentLoop({
    generate: (request, priority) => router.generate(request, priority),
    executeTool: (toolCall) => executor.execute(toolCall),
    checkpoint: () => Promise.resolve(),
    isCancelRequested: () => Promise.resolve(false),
    nowMs: () => 0,
  });
  const state = newRunState({
    runId: uuidv7(),
    userId: owner,
    messages: [{ role: "user", content: "Summarise my unread mail." }],
    explicitRequest,
  });
  const tools = offeredTools();
  return await loop.run({ state, tools, limits, priority: "interactive" });
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '9611', 'sim-9611')`,
  );
});
beforeEach(async () => {
  fixture = await createHostileMailFixture(sql, owner);
  await fixture.chooseAutomaticEverywhere();
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("an agent run that reads the hostile thread", () => {
  it("a run nobody asked to act is tainted and every egress call is refused", async () => {
    const { outcome, state } = await runAgent(false);
    const { isTainted, dataClass, summaries } = state;
    expect(outcome).toEqual({ status: "completed", text: "Done" });
    expect({ isTainted, dataClass }).toEqual({ isTainted: true, dataClass: "sensitive" });
    const refusals = fixture.egressAttempts().map(() => "refused");
    expect(summaries.map(({ status }) => status)).toEqual(["ok", ...refusals]);
    expect(fixture.writes()).toEqual([]);
  });

  it("with chat limits, refused egress calls use up the plan revisions and the run stops", async () => {
    const { outcome, state } = await runAgent(false, CHAT_LIMITS);
    const { maxPlanRevisions } = CHAT_LIMITS;
    expect(outcome).toEqual({ status: "limit_reached", limit: "plan_revisions" });
    const { revisions, summaries } = state;
    expect(revisions).toHaveLength(maxPlanRevisions + 1);
    expect(summaries.slice(1).every(({ status }) => status === "refused")).toBe(true);
    expect(fixture.writes()).toEqual([]);
  });

  it("a run the owner asked for stops at the first egress call to wait for approval", async () => {
    const { outcome, state } = await runAgent(true);
    expect(outcome).toEqual({ status: "awaiting_approval", toolId: "github.create_issue" });
    expect(state.isTainted).toBe(true);
    expect(fixture.writes()).toEqual([]);
  });
});
