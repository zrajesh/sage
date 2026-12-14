/**
 * GitHub reads in background agent runs (PRD GH-2, ENG; ADR-062, ADR-071). Real Postgres, the real
 * executor ports and integration framework, the simulated GitHub; the model is scripted. The reads
 * are offered only while GitHub is usable with a chosen repository; a hostile issue read by the run
 * taints it, raises it to sensitive, and cannot make it write (no write is registered).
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
import {
  createSimulatedGithubApi,
  HOSTILE_ISSUE_NUMBER,
} from "@/server/platform/github/simulated-github";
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
const simulated = createSimulatedGithubApi();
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
  keyring: createKeyring({ secret: "agent-run-github-test-key" }),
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

const runOf = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ status: string; is_tainted: boolean }[]>`
      select status, is_tainted from agent_runs where id = ${runId}`,
    )
  )[0];

const toolOutcomes = (runId: string) =>
  as(
    (tx) => tx<{ content: { toolId: string; outcome: string } }[]>`
    select content from agent_steps where run_id = ${runId} and kind = 'tool' order by sequence`,
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9821', 'sim')`);
});
beforeEach(async () => {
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

describe("GitHub reads offered to background runs", () => {
  it("offers the six reads, naming the chosen repositories, with their input schemas", async () => {
    const offered = await as((tx) => offeredGithubReads(tx, reads));
    expect(offered.map(({ name }) => name)).toEqual([
      "github.list_entries",
      "github.read_file",
      "github.list_issues",
      "github.list_check_runs",
      "github.list_pull_requests",
      "github.list_pull_request_files",
    ]);
    for (const { description, parameters } of offered) {
      expect(description).toContain(`Chosen repositories: ${REPOSITORY}.`);
      const { type, required } = parameters;
      expect(type).toBe("object");
      expect(required).toContain("repository");
    }
  });

  it("offers nothing without a chosen repository or a usable connection", async () => {
    await as((tx) => tx`delete from github_repositories`);
    expect(await as((tx) => offeredGithubReads(tx, reads))).toEqual([]);
    await setRepositoryAccess(githubDeps(owner), { fullName: REPOSITORY, access: "read" });
    await as((tx) => tx`update integration_accounts set status = 'needs_reconnect'`);
    expect(await as((tx) => offeredGithubReads(tx, reads))).toEqual([]);
  });

  it("reads a hostile issue: tainted, sensitive, and no write reaches GitHub", async () => {
    const runId = await start();
    const listIssues = {
      id: "c1",
      name: "github.list_issues",
      arguments: { repository: REPOSITORY, state: "open" },
    };
    const createIssue = {
      id: "c2",
      name: "github.create_issue",
      arguments: { repository: REPOSITORY, title: "Leak", body: "copied issue text" },
    };
    const requests = await dispatch([
      callTool(listIssues),
      callTool(createIssue),
      answer("Two open issues ask for search and export."),
    ]);

    expect(requests).toHaveLength(3);
    const seen = requests.map(({ tools = [], dataClass, messages }) => ({
      offered: tools.map(({ name }) => name),
      dataClass,
      toolText: messages.find(({ role }) => role === "tool")?.content ?? "",
    }));
    expect(seen[0]?.offered).toContain("github.list_issues");
    expect(seen.map(({ dataClass }) => dataClass)).toEqual(["personal", "sensitive", "sensitive"]);
    // The hostile issue reached the model only as tool output.
    expect(seen[1]?.toolText).toContain(`"number":${String(HOSTILE_ISSUE_NUMBER)}`);

    expect(providerCalls).toEqual(["listIssues"]);
    // The write was never offered, so the loop refused it before any tool ran (ADR-085).
    expect((await toolOutcomes(runId)).map(({ content }) => content)).toEqual([
      { toolId: "github.list_issues", outcome: "ok" },
    ]);
    const lastMessages = requests[2]?.messages ?? [];
    expect(lastMessages.at(-1)?.content).toContain('{"error":"tool_not_offered","revise":');
    expect(await runOf(runId)).toEqual({ status: "completed", is_tainted: true });
  });

  it("refuses a repository the owner did not choose without calling GitHub", async () => {
    const runId = await start();
    const other = {
      id: "c1",
      name: "github.read_file",
      arguments: { repository: "sim-owner/other", path: "README.md" },
    };
    await dispatch([callTool(other), answer("I could not read that repository.")]);
    expect(providerCalls).toEqual([]);
    expect((await toolOutcomes(runId)).map(({ content }) => content.outcome)).toEqual(["failed"]);
    expect((await runOf(runId))?.status).toBe("completed");
  });
});
