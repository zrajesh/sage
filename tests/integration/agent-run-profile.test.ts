/**
 * Capability profiles on background runs (ADV-1, ADR-085). Real Postgres; the model and the tools
 * are simulated at their ports. A run's profile narrows the tools it is offered and sets its limits,
 * and both survive a checkpoint.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AgentPorts } from "@/server/agent/loop";
import { PROFILES } from "@/server/agent/profiles";
import type { ProfileId } from "@/server/agent/types";
import { loadBackgroundRun, startBackgroundRun } from "@/server/modules/usage/service";
import { dispatchDue, type WorkflowHandler } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import type { RouteOutcome } from "@/server/platform/llm/router";
import type { ModelRequest, ToolDefinition } from "@/server/platform/llm/types";
import { createAgentRunHandler } from "@/workflows/agent-run";
import { ANSWER, ASK_TOOL, LOOKUP_TOOL, OK_TOOL } from "../helpers/agent-run-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const idle: WorkflowHandler = () => Promise.resolve();

const tool = (name: string): ToolDefinition => ({ name, description: name, parameters: {} });
const AVAILABLE = [
  LOOKUP_TOOL,
  tool("research.search_web"),
  tool("knowledge.search"),
  tool("github.list_issues"),
  tool("tasks.create"),
  tool("tasks.list"),
];

/** A model step that lists tasks; each call differs, so no repeat guard or failure ends the run. */
const listTasks = (index: number): RouteOutcome => ({
  status: "ok",
  routeKey: "sim:standard",
  result: {
    text: "",
    toolCalls: [{ id: `call-${String(index)}`, name: "tasks.list", arguments: { page: index } }],
    usage: { inputTokens: 10, outputTokens: 5 },
    finishReason: "tool_calls",
  },
});

/** Runs due work with a scripted model; returns every request the model received. */
async function dispatch(outcomes: RouteOutcome[]): Promise<ModelRequest[]> {
  const requests: ModelRequest[] = [];
  const generate: AgentPorts["generate"] = (request) => {
    requests.push(request);
    return Promise.resolve(outcomes[requests.length - 1] ?? ANSWER);
  };
  const agentRun = createAgentRunHandler({
    db: sql,
    tools: AVAILABLE,
    generate,
    executeTool: () => Promise.resolve(OK_TOOL),
  });
  await dispatchDue(sql, {
    handlers: {
      memory_extraction: idle,
      document_indexing: idle,
      automation_run: idle,
      notification_delivery: idle,
      agent_run: agentRun,
      research_run: idle,
      briefing: idle,
      shopping_run: idle,
      price_check: idle,
      suggestion_scan: idle,
      evaluation_run: idle,
      conversation_summary: idle,
    },
  });
  return requests;
}

async function start(profile?: ProfileId): Promise<string> {
  return await as((tx) =>
    startBackgroundRun(tx, {
      userId: owner,
      messages: [{ role: "user", content: "Look this up." }],
      ...(profile === undefined ? {} : { profile }),
    }),
  );
}

async function runOf(runId: string) {
  const rows = await as(
    (tx) => tx<{ status: string; error_code: string | null }[]>`
      select status, error_code from agent_runs where id = ${runId}`,
  );
  return rows[0];
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9621', 'sim')`);
});
beforeEach(async () => {
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from agent_runs`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("capability profiles on background runs", () => {
  it("a run started without a profile is a general run at depth 0, offered every tool", async () => {
    const runId = await start();
    const stored = await as((tx) => loadBackgroundRun(tx, runId));
    expect(stored?.state).toMatchObject({ profile: "general", depth: 0 });
    const [first] = await dispatch([ANSWER]);
    // A run the owner started may also delegate (ADR-085).
    expect(first?.tools?.map(({ name }) => name)).toEqual([
      "agent.delegate",
      ...AVAILABLE.map(({ name }) => name),
    ]);
  });

  it("a research run is offered only research tools and is refused any other", async () => {
    const runId = await start("research");
    const requests = await dispatch([ASK_TOOL, ANSWER]);
    expect(requests[0]?.tools?.map(({ name }) => name)).toEqual([
      "research.search_web",
      "knowledge.search",
    ]);
    const stored = await as((tx) => loadBackgroundRun(tx, runId));
    expect(stored?.state).toMatchObject({
      profile: "research",
      summaries: [{ toolId: "lookup", status: "tool_not_offered" }],
    });
    expect(await runOf(runId)).toEqual({ status: "completed", error_code: null });
  });

  it("a planning run stops at the planning profile's iteration limit", async () => {
    const runId = await start("planning");
    const { maxIterations } = PROFILES.planning.limits;
    const steps = Array.from({ length: maxIterations + 5 }, (_, index) => listTasks(index));
    const requests = await dispatch(steps);
    expect(requests).toHaveLength(maxIterations);
    expect(await runOf(runId)).toEqual({ status: "failed", error_code: "limit_iterations" });
  });

  it("reads a checkpoint written before profiles as a general run the owner started", async () => {
    const runId = await start();
    await as(
      (tx) => tx`update agent_runs set state = state - 'profile' - 'depth' where id = ${runId}`,
    );
    const stored = await as((tx) => loadBackgroundRun(tx, runId));
    expect(stored?.state).toMatchObject({ profile: "general", depth: 0 });
  });
});
