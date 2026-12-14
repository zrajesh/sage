/**
 * Provider rate limits in background agent runs (PRD INT; ADR-122). Real Postgres, the real executor
 * ports, integration framework and workflow dispatcher, the simulated GitHub under a simulated rate
 * limit; the model is scripted. A rate-limited read parks the run until the limit resets, says so on
 * the run, and the same read runs again once it has; the connection stays connected.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setRepositoryAccess, type GithubDeps } from "@/server/modules/github/service";
import { createGithubReadTools, offeredGithubReads } from "@/server/modules/github/tools";
import {
  connectAccount,
  getAccessToken,
  type IntegrationDeps,
} from "@/server/modules/integrations/service";
import { createPostgresExecutor, createRegistry } from "@/server/modules/tools/service";
import { startBackgroundRun } from "@/server/modules/usage/service";
import { dispatchDue, type WorkflowHandler } from "@/server/modules/workflows/service";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedGithubApi } from "@/server/platform/github/simulated-github";
import { withSimulatedRateLimit } from "@/server/platform/simulated-rate-limit";
import type { ModelRequest, ToolCall } from "@/server/platform/llm/types";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { createSimulatedOAuth } from "@/server/platform/oauth/simulated-oauth";
import { REQUESTED_SCOPES } from "@/server/platform/oauth/types";
import { createAgentRunHandler } from "@/workflows/agent-run";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const idle: WorkflowHandler = () => Promise.resolve();
const REPOSITORY = "sim-owner/notes-app";
const NOW = new Date("2026-03-10T08:00:00Z");

const providerCalls: string[] = [];
const LIMIT_SECONDS = 900;
let limitedFor: number | undefined;
const simulated = withSimulatedRateLimit(createSimulatedGithubApi(), {
  limitedFor: () => limitedFor,
});
/** The simulated GitHub, recording each method called. */
const github = new Proxy(simulated, {
  get(object, key, receiver) {
    const value: unknown = Reflect.get(object, key, receiver);
    if (typeof value !== "function") {
      return value;
    }
    return (...args: unknown[]): unknown => {
      providerCalls.push(String(key));
      return Reflect.apply(value, object, args);
    };
  },
});

const integration: IntegrationDeps = {
  db: sql,
  userId: owner,
  oauth: createSimulatedOAuth("github", REQUESTED_SCOPES.github),
  keyring: createKeyring({ secret: "agent-run-rate-limit-test-key" }),
  now: NOW,
};
const githubDeps = (userId: string): GithubDeps => ({
  db: sql,
  userId,
  api: github,
  accessToken: () => getAccessToken(integration),
});
const reads = createGithubReadTools(githubDeps);
const executor = createPostgresExecutor({ db: sql, registry: createRegistry(reads) });

const usage = { inputTokens: 10, outputTokens: 5 };
const callTool = (call: ToolCall): RouteOutcome => ({
  status: "ok",
  routeKey: "sim:standard",
  result: { text: "", toolCalls: [call], usage, finishReason: "tool_calls" },
});
const answer = (text: string): RouteOutcome => ({
  status: "ok",
  routeKey: "sim:standard",
  result: { text, toolCalls: [], usage, finishReason: "stop" },
});

/** Runs due background work with a scripted model; returns every request the model received. */
async function dispatch(outcomes: RouteOutcome[]): Promise<ModelRequest[]> {
  const requests: ModelRequest[] = [];
  const agentRun = createAgentRunHandler({
    db: sql,
    tools: (tx) => offeredGithubReads(tx, reads),
    generate: (request) => {
      requests.push(request);
      const next = outcomes[requests.length - 1];
      return next === undefined
        ? Promise.reject(new Error("script exhausted"))
        : Promise.resolve(next);
    },
    executeTool: (call) => executor.execute(call),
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

const start = () =>
  as((tx) =>
    startBackgroundRun(tx, {
      userId: owner,
      messages: [{ role: "user", content: "What do the open issues in notes-app ask for?" }],
    }),
  );

type RunRow = { status: string; error_code: string | null; resume_at: Date | null };

const runOf = async (runId: string) =>
  (
    await as(
      (tx) => tx<RunRow[]>`
      select status, error_code, resume_at from agent_runs where id = ${runId}`,
    )
  )[0];

const toolOutcomes = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ content: { toolId: string; outcome: string } }[]>`
      select content from agent_steps where run_id = ${runId} and kind = 'tool' order by sequence`,
    )
  ).map(({ content }) => content.outcome);

const makeDue = (runId: string) =>
  as((tx) => tx`update workflow_records set next_attempt_at = now() where subject_id = ${runId}`);

const accountStatus = async () =>
  (await as((tx) => tx<{ status: string }[]>`select status from integration_accounts`))[0]?.status;

const LIST_ISSUES = {
  id: "c1",
  name: "github.list_issues",
  arguments: { repository: REPOSITORY, state: "open" },
};

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9822', 'sim')`);
});
beforeEach(async () => {
  limitedFor = undefined;
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from agent_runs`);
  await sql`truncate integration_accounts, github_repositories cascade`;
  const redirectUri = "http://localhost:3000/api/v1/integrations/callback";
  await connectAccount({ ...integration, code: "sim-ok", redirectUri, codeVerifier: "v" });
  await setRepositoryAccess(githubDeps(owner), { fullName: REPOSITORY, access: "read" });
  providerCalls.length = 0;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("a rate-limited GitHub read in a background run", () => {
  it("waits for the reset, says why, and runs the same read again", async () => {
    const runId = await start();
    limitedFor = LIMIT_SECONDS;
    const before = Date.now();
    const first = await dispatch([callTool(LIST_ISSUES)]);
    expect(first).toHaveLength(1);
    expect(providerCalls).toEqual(["listIssues"]);

    const waiting = await runOf(runId);
    expect(waiting).toMatchObject({ status: "awaiting_quota", error_code: "rate_limited" });
    const resumeMs = waiting?.resume_at?.getTime() ?? 0;
    expect(resumeMs).toBeGreaterThanOrEqual(before + LIMIT_SECONDS * 1000 - 1000);
    expect(resumeMs).toBeLessThanOrEqual(Date.now() + LIMIT_SECONDS * 1000 + 1000);
    // The turned-away try shows in the run's steps; a limit is not a broken connection.
    expect(await toolOutcomes(runId)).toEqual(["rate_limited"]);
    expect(await accountStatus()).toBe("active");

    // Not due before the reset: dispatching now does nothing.
    expect(await dispatch([])).toEqual([]);

    limitedFor = undefined;
    await makeDue(runId);
    const resumed = await dispatch([answer("Two open issues ask for search and export.")]);
    expect(resumed).toHaveLength(1);
    expect(resumed[0]?.messages.at(-1)?.content).toContain('"number":');
    expect(providerCalls).toEqual(["listIssues", "listIssues"]);
    expect(await toolOutcomes(runId)).toEqual(["rate_limited", "ok"]);
    expect(await runOf(runId)).toMatchObject({ status: "completed", error_code: null });
  });

  it("gives up after three resets and reports the read as rate limited", async () => {
    const runId = await start();
    limitedFor = LIMIT_SECONDS;
    await dispatch([callTool(LIST_ISSUES)]);
    for (let reset = 0; reset < 2; reset += 1) {
      await makeDue(runId);
      expect(await dispatch([])).toEqual([]);
      expect((await runOf(runId))?.status).toBe("awaiting_quota");
    }
    await makeDue(runId);
    const final = await dispatch([answer("GitHub is limiting requests; try again later.")]);
    expect(final[0]?.messages.at(-1)?.content).toContain('"error":"rate_limited"');
    expect(providerCalls).toHaveLength(4);
    expect(await toolOutcomes(runId)).toEqual(Array.from({ length: 4 }, () => "rate_limited"));
    expect(await runOf(runId)).toMatchObject({ status: "completed", error_code: null });
  });
});
