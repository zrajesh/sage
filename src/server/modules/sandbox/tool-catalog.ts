/**
 * The sandbox and browser tools the owner can switch in Settings (ADV-3, ADV-4; ADR-088). A unit
 * test keeps this list equal to the tool definitions (IDs, risk and effect). A tool the owner
 * switched off is not offered to the model at all, and browser tools only once a site is allowed.
 * Public: SANDBOX_TOOL_CATALOG, offeredSandboxTools(tx, tools), type SandboxCatalogTool.
 */
import { modelToolsOf, toolModes, type Risk, type Tool } from "@/server/modules/tools/service";
import type { Tx } from "@/server/platform/db/tx";
import type { ToolDefinition } from "@/server/platform/llm/types";
import { getAllowedHosts } from "./allowed-hosts";
import { BROWSER_OPEN_PAGE_TOOL_ID, BROWSER_SUBMIT_FORM_TOOL_ID } from "./browser-tools";
import { SANDBOX_RUN_CODE_TOOL_ID } from "./tools";

export type SandboxCatalogTool = {
  id: string;
  label: string;
  risk: Risk;
  /** Acting tools change something outside Sage and always ask (ACT-3). */
  isActing: boolean;
};

export const SANDBOX_TOOL_CATALOG: readonly SandboxCatalogTool[] = [
  { id: SANDBOX_RUN_CODE_TOOL_ID, label: "Run code in a sandbox", risk: "read", isActing: false },
  {
    id: BROWSER_OPEN_PAGE_TOOL_ID,
    label: "Open pages on allowed sites",
    risk: "read",
    isActing: false,
  },
  {
    id: BROWSER_SUBMIT_FORM_TOOL_ID,
    label: "Submit forms on allowed sites",
    risk: "external_write",
    isActing: true,
  },
];

const BROWSER_TOOL_IDS = new Set([BROWSER_OPEN_PAGE_TOOL_ID, BROWSER_SUBMIT_FORM_TOOL_ID]);

/** The tools offered to the model for this owner: none switched off, browser tools with a site. */
export async function offeredSandboxTools(
  tx: Tx,
  tools: readonly Tool[],
): Promise<ToolDefinition[]> {
  const modes = await toolModes(tx, SANDBOX_TOOL_CATALOG);
  const hasSites = (await getAllowedHosts(tx)).length > 0;
  return modelToolsOf(
    tools.filter(({ id }) => modes.get(id) !== "off" && (hasSites || !BROWSER_TOOL_IDS.has(id))),
  );
}
