/**
 * Browser actions in background runs (PRD ADV-3; ADR-087). Real Postgres, the real executor and the
 * simulated browser; the model is scripted. Pages open only on the owner's allowed list (redirects
 * included), their content taints the run, the model cannot widen the list, and submitting a form
 * needs the owner's request and approval before anything is sent.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decideApproval,
  listPendingApprovals,
  untrustedSourceLabels,
} from "@/server/modules/approvals/service";
import { getAllowedHosts, setAllowedHosts } from "@/server/modules/sandbox/allowed-hosts";
import { createBrowserTools } from "@/server/modules/sandbox/browser-tools";
import { offeredSandboxTools, SANDBOX_TOOL_CATALOG } from "@/server/modules/sandbox/tool-catalog";
import {
  createPostgresExecutor,
  createRegistry,
  defaultMode,
  setToolMode,
} from "@/server/modules/tools/service";
import { startBackgroundRun } from "@/server/modules/usage/service";
import {
  dispatchDue,
  wakeWorkflow,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import type { Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import type { ModelRequest, ToolCall } from "@/server/platform/llm/types";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { createSimulatedBrowser } from "@/server/platform/sandbox/simulated-browser";
import { createAgentRunHandler } from "@/workflows/agent-run";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const idle: WorkflowHandler = () => Promise.resolve();

const browser = createSimulatedBrowser();
const allowedHostsFor = (userId: string) => withOwner(sql, userId, getAllowedHosts);
const tools = createBrowserTools({ browser, allowedHostsFor });
const executor = createPostgresExecutor({ db: sql, registry: createRegistry(tools) });
const offered = (tx: Tx) => offeredSandboxTools(tx, tools);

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

async function dispatch(outcomes: RouteOutcome[]): Promise<ModelRequest[]> {
  const requests: ModelRequest[] = [];
  const agentRun = createAgentRunHandler({
    db: sql,
    tools: offered,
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

const start = (explicitRequest = false) =>
  as((tx) =>
    startBackgroundRun(tx, {
      userId: owner,
      explicitRequest,
      messages: [{ role: "user", content: "Send the docs team my feedback on the handbook." }],
    }),
  );

const runOf = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ status: string; is_tainted: boolean }[]>`
      select status, is_tainted from agent_runs where id = ${runId}`,
    )
  )[0];

const toolOutcomes = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ content: { toolId: string; outcome: string } }[]>`
      select content from agent_steps where run_id = ${runId} and kind = 'tool' order by sequence`,
    )
  ).map(({ content: { toolId, outcome } }) => ({ toolId, outcome }));

const toolText = (requests: ModelRequest[]) =>
  requests[1]?.messages.find(({ role }) => role === "tool")?.content ?? "";

const openPage = (url: string): ToolCall => ({
  id: "c1",
  name: "browser.open_page",
  arguments: { url },
});
const feedback = {
  url: "https://docs.example/feedback",
  formIndex: 0,
  action: "https://docs.example/feedback/send",
  method: "post",
  fixedValues: { form_version: "3" },
  fields: { name: "Sam", message: "Synthetic feedback" },
};
const submitCall = (args: object): ToolCall => ({
  id: "c1",
  name: "browser.submit_form",
  arguments: { ...args },
});

const approvalInputs = (runId: string) =>
  as(
    (tx) => tx<{ input: unknown }[]>`
    select input from approval_requests where run_id = ${runId} order by created_at`,
  );

async function approveAndResume(runId: string, outcomes: RouteOutcome[]): Promise<void> {
  const [request] = await as(
    (tx) => tx<{ id: string }[]>`select id from approval_requests where run_id = ${runId}`,
  );
  await as(async (tx) => {
    await decideApproval(tx, { id: request?.id ?? "", decision: "approved", now: new Date() });
    await wakeWorkflow(tx, { kind: "agent_run", subjectId: runId });
  });
  await dispatch(outcomes);
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9823', 'sim')`);
});
beforeEach(async () => {
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from agent_runs`);
  await as((tx) => setAllowedHosts(tx, { userId: owner, hosts: ["docs.example"] }));
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("the owner's allowed list", () => {
  it("is stored per owner and a bad stored entry never widens it", async () => {
    expect(await as(getAllowedHosts)).toEqual(["docs.example"]);
    await as(
      (tx) =>
        tx`update user_settings set settings = settings || '{"browserAllowedHosts":["localhost"]}'`,
    );
    expect(await as(getAllowedHosts)).toEqual([]);
    expect(await withOwner(sql, uuidv7(), getAllowedHosts)).toEqual([]);
  });

  it("does not offer a tool the owner switched off, and the executor denies it", async () => {
    const tool = SANDBOX_TOOL_CATALOG.find(({ id }) => id === "browser.open_page");
    if (tool === undefined) throw new Error("missing catalog entry");
    const { id: toolId, risk } = tool;
    await as((tx) => setToolMode(tx, { userId: owner, tool, mode: "off" }));
    try {
      const runId = await start();
      const requests = await dispatch([
        callTool(openPage("https://docs.example/handbook")),
        answer("Switched off."),
      ]);
      const names = requests[0]?.tools?.map(({ name }) => name) ?? [];
      expect(names).toContain("browser.submit_form");
      expect(names).not.toContain("browser.open_page");
      expect(await toolOutcomes(runId)).toEqual([]);
      const direct = await executor.execute({
        ...{ userId: owner, runId, toolId, idempotencyKey: "k-off" },
        ...{ rawInput: { url: "https://docs.example/handbook" }, isTainted: false },
        explicitRequest: true,
      });
      expect(direct).toEqual({ status: "denied" });
    } finally {
      await as((tx) => setToolMode(tx, { userId: owner, tool, mode: defaultMode(risk) }));
    }
  });

  it("offers no browser tool while the list is empty", async () => {
    await as((tx) => setAllowedHosts(tx, { userId: owner, hosts: [] }));
    await start();
    const requests = await dispatch([answer("I cannot browse.")]);
    expect(requests[0]?.tools?.map(({ name }) => name) ?? []).not.toContain("browser.open_page");
  });
});

describe("browser.open_page in background runs", () => {
  it("reads an allowed page as untrusted content and taints the run", async () => {
    const runId = await start();
    const requests = await dispatch([
      callTool(openPage("https://docs.example/handbook")),
      answer("Done."),
    ]);
    expect(requests[0]?.tools?.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["browser.open_page", "browser.submit_form"]),
    );
    expect(toolText(requests)).toContain("Releases go out on Thursdays");
    expect(await toolOutcomes(runId)).toEqual([{ toolId: "browser.open_page", outcome: "ok" }]);
    expect(await runOf(runId)).toEqual({ status: "completed", is_tainted: true });
  });

  it("refuses a site off the list and a redirect that leaves it", async () => {
    await start();
    const off = await dispatch([
      callTool(openPage("https://notes.example.test/weekly-review")),
      answer("No."),
    ]);
    expect(toolText(off)).toContain("not on your allowed list");
    await as((tx) => tx`delete from agent_runs`);
    await start();
    const redirect = await dispatch([
      callTool(openPage("https://docs.example/redirect-notes")),
      answer("No."),
    ]);
    expect(toolText(redirect)).toContain("not on your allowed list");
    expect(toolText(redirect)).not.toContain("weekly review");
  });
});

describe("browser.submit_form in background runs", () => {
  it("is refused when the owner did not ask for it", async () => {
    const runId = await start(false);
    await dispatch([callTool(submitCall(feedback)), answer("I did not send it.")]);
    expect(await toolOutcomes(runId)).toEqual([
      { toolId: "browser.submit_form", outcome: "refused" },
    ]);
    expect(browser.submissions()).toEqual([]);
  });

  it("waits for the owner's approval, which shows everything that would be sent", async () => {
    const runId = await start(true);
    await dispatch([callTool(submitCall(feedback))]);
    expect((await runOf(runId))?.status).toBe("awaiting_approval");
    expect(browser.submissions()).toEqual([]);
    const [request] = await approvalInputs(runId);
    expect(JSON.stringify(request?.input)).toContain('"form_version":"3"');
    const [clean] = await as(
      (tx) => tx<{ untrusted_sources: string[] }[]>`
      select untrusted_sources from approval_requests where run_id = ${runId}`,
    );
    expect(clean?.untrusted_sources).toEqual([]);
    expect(JSON.stringify(request?.input)).toContain("https://docs.example/feedback/send");
  });

  it("names the untrusted pages the run read on the approval card (security 4)", async () => {
    const runId = await start(true);
    await dispatch([
      callTool(openPage("https://docs.example/handbook")),
      callTool(openPage("https://docs.example/feedback")),
      callTool(submitCall(feedback)),
    ]);
    expect((await runOf(runId))?.status).toBe("awaiting_approval");
    const [stored] = await as(
      (tx) => tx<{ untrusted_sources: string[] }[]>`
      select untrusted_sources from approval_requests where run_id = ${runId}`,
    );
    expect(stored?.untrusted_sources).toEqual(["browser.open_page"]);
    const pending = await as((tx) => listPendingApprovals(tx, new Date()));
    const [shown] = pending.filter((approval) => approval.runId === runId);
    expect(shown?.untrustedSources).toEqual(["browser.open_page"]);
    expect(untrustedSourceLabels(shown?.untrustedSources ?? [])).toEqual(["Web pages"]);
  });

  it("sends exactly the approved form once approved", async () => {
    const before = browser.submissions().length;
    const runId = await start(true);
    await dispatch([callTool(submitCall(feedback))]);
    await approveAndResume(runId, [answer("Sent.")]);
    expect(await toolOutcomes(runId)).toEqual([
      { toolId: "browser.submit_form", outcome: "needs_approval" },
      { toolId: "browser.submit_form", outcome: "ok" },
    ]);
    expect(browser.submissions().slice(before)).toEqual([
      {
        action: "https://docs.example/feedback/send",
        method: "post",
        fields: { form_version: "3", name: "Sam", message: "Synthetic feedback" },
      },
    ]);
  });

  it("sends nothing when the page's form is not the approved one", async () => {
    const before = browser.submissions().length;
    const runId = await start(true);
    const changed = { ...feedback, fixedValues: { form_version: "2" } };
    await dispatch([callTool(submitCall(changed))]);
    const requests: RouteOutcome[] = [answer("The form changed.")];
    await approveAndResume(runId, requests);
    expect(browser.submissions()).toHaveLength(before);
    expect((await runOf(runId))?.status).toBe("completed");
  });
});
