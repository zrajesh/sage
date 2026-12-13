/**
 * Chat reply steps around the model call (AGT-1, AGT-3). Responsibility: classify the owner's latest
 * message and pick the tools offered for its intent; turn a text answer into the reply, keeping its
 * plan only when one was asked for. Public: classifiedTools, textAnswer.
 */
import type { Citation, Plan, ToolBlock } from "@/contracts/chat";
import { classifyIntent, offersChatTools, type Intent } from "@/server/agent/intent";
import { planFrom } from "@/server/agent/plan";
import { resolveCitations, type KnowledgeSource } from "@/server/modules/knowledge/service";
import type { ChatMessage, ToolDefinition } from "@/server/platform/llm/types";
import type { ReplyPorts } from "./reply";

/** Classifies the owner's latest message (AGT-1) and picks the tools offered for its intent. */
export function classifiedTools(
  history: readonly ChatMessage[],
  isDocumentChat: boolean,
  ports: ReplyPorts,
): {
  intent: Intent;
  isComplex: boolean;
  tools: { tools?: ToolDefinition[] };
  run: ReturnType<ReplyPorts["tools"]>["run"];
} {
  const ownerText = history.findLast(({ role }) => role === "user")?.content ?? "";
  const { intent, isComplex } = classifyIntent(ownerText, { isDocumentChat });
  const { definitions, run } = ports.tools();
  const offered = offersChatTools(intent) ? definitions : [];
  return { intent, isComplex, tools: offered.length > 0 ? { tools: offered } : {}, run };
}

/**
 * A text answer: its plan block (kept only when a plan was asked for, so text quoted from
 * elsewhere cannot add one) is removed, then its citations are checked against the passages.
 */
export function textAnswer(
  text: string,
  sources: readonly KnowledgeSource[],
  needsPlan: boolean,
): { text: string; citations: Citation[]; tools: ToolBlock[]; plan: Plan | null } {
  const { plan, text: answer } = planFrom(text);
  return { ...resolveCitations(answer, sources), tools: [], plan: needsPlan ? plan : null };
}
