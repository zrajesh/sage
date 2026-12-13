/**
 * Shared pieces for the chat handoff integration tests (ADR-053, ADR-104): a scripted model that
 * keeps every request, and one dispatcher pass with only the agent run handler live.
 */
import type postgres from "postgres";
import type { AgentPorts } from "@/server/agent/loop";
import { dispatchDue, type WorkflowHandler } from "@/server/modules/workflows/service";
import type { ModelRequest } from "@/server/platform/llm/types";
import { createAgentRunHandler, type AgentRunDeps } from "@/workflows/agent-run";

const idle: WorkflowHandler = () => Promise.resolve();

/** A scripted model that keeps every request it receives. */
export function model(outcomes: Awaited<ReturnType<AgentPorts["generate"]>>[]) {
  const requests: ModelRequest[] = [];
  const generate: AgentPorts["generate"] = (request) => {
    const next = outcomes[requests.length];
    requests.push(request);
    return next === undefined
      ? Promise.reject(new Error("script exhausted"))
      : Promise.resolve(next);
  };
  return { generate, requests };
}

export function dispatch(sql: postgres.Sql, generate: AgentPorts["generate"]) {
  const executeTool: AgentRunDeps["executeTool"] = () =>
    Promise.reject(new Error("no tools in a chat handoff"));
  const agentRun = createAgentRunHandler({ db: sql, tools: [], generate, executeTool });
  return dispatchDue(sql, {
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
}
