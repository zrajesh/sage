/**
 * Sandbox module's public face for other modules. Responsibility: tell a run started from the
 * owner's message which acting tools that message asks for. Public: requestedActs(ownerText),
 * sandboxToolLabel(toolId).
 */
export { requestedActs } from "./requested-acts";
import { SANDBOX_TOOL_CATALOG } from "./tool-catalog";

/** The owner-facing name of a sandbox tool (for example "Submit forms on allowed sites"), if it is one. */
export function sandboxToolLabel(toolId: string): string | undefined {
  return SANDBOX_TOOL_CATALOG.find(({ id }) => id === toolId)?.label;
}
