/**
 * Approval wording (TOOL-4). Responsibility: say what a pending request does in plain words,
 * from the owner-facing tool names, and name who asked for it (a chat or a background run) with a
 * link to it, and name the untrusted content the run had read before it asked (security 4). Never
 * shows a tool ID. Public: actionSentence(toolId, target), requesterItem(requester),
 * untrustedSourceLabels(toolIds).
 */
import type { ApprovalRequester } from "@/contracts/approvals";
import { integrationToolLabel } from "@/server/modules/integrations/service";
import { sandboxToolLabel } from "@/server/modules/sandbox/service";
import type { Requester } from "./service";

const OWN_TOOLS: Readonly<Record<string, string>> = { "tasks.create": "Create a task" };

function mcpLabel(toolId: string): string | undefined {
  const [prefix, , ...name] = toolId.split(".");
  return prefix === "mcp" && name.length > 0
    ? `Use “${name.join(".")}” from a connected MCP server`
    : undefined;
}

function actionLabel(toolId: string): string {
  return (
    integrationToolLabel(toolId) ??
    sandboxToolLabel(toolId) ??
    OWN_TOOLS[toolId] ??
    mcpLabel(toolId) ??
    "Use a connected tool"
  );
}

/** "Send mail", or "Create a task: “Buy milk”" when the request names its target. */
export function actionSentence(toolId: string, target: string): string {
  const label = actionLabel(toolId);
  const named = target.trim();
  return named === "" || named === toolId ? label : `${label}: “${named}”`;
}

export function requesterItem(requester: Requester): ApprovalRequester {
  if (requester.kind === "run") {
    const { runId } = requester;
    return { kind: "run", label: "A background run", href: `/activity/runs/${runId}` };
  }
  const { conversationId, title } = requester;
  const name = title === null || title.trim() === "" ? "Untitled chat" : title.trim();
  return { kind: "chat", label: `Chat “${name}”`, href: `/chat/${conversationId}` };
}

/** What a tool's untrusted output is, in the owner's words, by the tool's family. */
const SOURCE_LABELS: Readonly<Record<string, string>> = {
  gmail: "Email",
  calendar: "Calendar events",
  github: "GitHub content",
  browser: "Web pages",
  sandbox: "Code output",
  mcp: "Results from a connected MCP server",
  knowledge: "Your documents",
  agent: "A delegated run's report",
  chat: "Earlier replies in this chat",
};

/** One label per kind of untrusted content read, in the order first read. */
export function untrustedSourceLabels(toolIds: readonly string[]): string[] {
  const labels = toolIds.map((toolId) => {
    const [family = ""] = toolId.split(".");
    return SOURCE_LABELS[family] ?? "Results from a connected tool";
  });
  return [...new Set(labels)];
}
