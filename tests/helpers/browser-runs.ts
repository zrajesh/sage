/**
 * Background agent runs with the simulated browser, for integration tests: real Postgres and the
 * real executor; the model is scripted. With `isScreening`, guard-tier screening is answered by the
 * simulated guard and is not part of the script or of the returned requests.
 * Public: sql, owner, as, browser, executor, dispatch(outcomes, options), callTool, answer, start,
 * runOf, openPage, OWNER_TEXT.
 */
import postgres from "postgres";
import { vi } from "vitest";
import { getAllowedHosts } from "@/server/modules/sandbox/allowed-hosts";
import { createBrowserTools } from "@/server/modules/sandbox/browser-tools";
import { offeredSandboxTools } from "@/server/modules/sandbox/tool-catalog";
import { createPostgresExecutor, createRegistry } from "@/server/modules/tools/service";
import { ownerUrlsOf } from "@/server/modules/tools/service";
import { startBackgroundRun } from "@/server/modules/usage/service";
import { dispatchDue, type WorkflowHandler } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import type { ModelRequest, ToolCall } from "@/server/platform/llm/types";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { simulatedGuardReply } from "@/server/platform/llm/simulated-guard";
import { createSimulatedBrowser } from "@/server/platform/sandbox/simulated-browser";
import { createAgentRunHandler } from "@/workflows/agent-run";
import { TEST_DATABASE_URL } from "./test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

export const sql = postgres(TEST_DATABASE_URL, { max: 8 });
export const owner = uuidv7();
export const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const idle: WorkflowHandler = () => Promise.resolve();

export const browser = createSimulatedBrowser();
const allowedHostsFor = (userId: string) => withOwner(sql, userId, getAllowedHosts);
const tools = createBrowserTools({ browser, allowedHostsFor });
export const executor = createPostgresExecutor({ db: sql, registry: createRegistry(tools) });
const offered = (tx: Tx) => offeredSandboxTools(tx, tools);

const usage = { inputTokens: 10, outputTokens: 5 };
export const callTool = (call: ToolCall): RouteOutcome => ({
  status: "ok",
  routeKey: "sim:standard",
  result: { text: "", toolCalls: [call], usage, finishReason: "tool_calls" },
});
export const answer = (text: string): RouteOutcome => ({
  status: "ok",
  routeKey: "sim:standard",
  result: { text, toolCalls: [], usage, finishReason: "stop" },
});

/** Runs due work with the scripted model; returns the requests the script answered. */
export async function dispatch(
  outcomes: RouteOutcome[],
  options: { isScreening?: boolean } = {},
): Promise<ModelRequest[]> {
  const { isScreening = false } = options;
  const requests: ModelRequest[] = [];
  const agentRun = createAgentRunHandler({
    db: sql,
    tools: offered,
    isScreening,
    generate: (request) => {
      const guard = simulatedGuardReply(request);
      if (guard !== undefined) {
        return Promise.resolve({ ...answer(guard), routeKey: "sim:guard" });
      }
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

/** The owner's message names the handbook and feedback pages, so a tainted run may open them. */
export const OWNER_TEXT =
  "Send the docs team my feedback on the handbook: https://docs.example/handbook, " +
  "form at https://docs.example/feedback.";

export const start = (explicitRequest = false) =>
  as((tx) =>
    startBackgroundRun(tx, {
      userId: owner,
      explicitRequest,
      messages: [{ role: "user", content: OWNER_TEXT }],
      ownerUrls: ownerUrlsOf([OWNER_TEXT]),
    }),
  );

export const runOf = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ status: string; is_tainted: boolean }[]>`
      select status, is_tainted from agent_runs where id = ${runId}`,
    )
  )[0];

export const openPage = (url: string): ToolCall => ({
  id: "c1",
  name: "browser.open_page",
  arguments: { url },
});
