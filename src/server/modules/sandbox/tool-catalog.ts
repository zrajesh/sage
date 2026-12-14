/**
 * The background-work tools the owner can switch in Settings: sandbox and browser tools (ADV-3,
 * ADV-4; ADR-088) and handing part of a job to a sub-run (ADV-2; ADR-135). A unit test keeps this
 * list equal to the tool definitions (IDs, risk and effect). A tool the owner switched off is not
 * offered to the model at all, and browser tools only once a site is allowed.
 * Public: SANDBOX_TOOL_CATALOG, DELEGATE_TOOL_ID, DELEGATE_CATALOG_TOOL,
 * offeredSandboxTools(tx, tools), type SandboxCatalogTool.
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

/** The delegate tool runs outside the tool executor (src/workflows/agent-delegation.ts). */
export const DELEGATE_TOOL_ID = "agent.delegate";

export const DELEGATE_CATALOG_TOOL: SandboxCatalogTool = {
  id: DELEGATE_TOOL_ID,
  label: "Hand part of a job to a specialist sub-run",
  risk: "read",
  isActing: false,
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
  DELEGATE_CATALOG_TOOL,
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
