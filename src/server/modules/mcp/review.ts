/**
 * MCP tool review (PRD MCP; architecture 06 section 4 item 8). Responsibility: compare the tools a
 * server offers now with the ones Sage stored, so that a new tool starts off and a tool whose name,
 * description or schema changed is switched off until the owner reviews it again. A fingerprint
 * covers exactly what the model would see, so any change to it counts.
 * Public: toolFingerprint, reconcileTools, types StoredMcpTool, McpToolReview.
 */
import { createHash } from "node:crypto";
import { canonicalJson } from "@/server/platform/crypto/action-hash";
import type { McpToolDescriptor } from "@/server/platform/mcp/types";

export type McpReviewState = "new" | "approved" | "changed" | "removed";

export type StoredMcpTool = {
  name: string;
  fingerprint: string;
  reviewState: McpReviewState;
  isEnabled: boolean;
};

export type McpToolReview = StoredMcpTool & {
  /** The current descriptor; absent when the server no longer offers the tool. */
  descriptor: McpToolDescriptor | undefined;
};

export function toolFingerprint(tool: McpToolDescriptor): string {
  const { name, description, inputSchema } = tool;
  return createHash("sha256")
    .update(canonicalJson([name, description, inputSchema]))
    .digest("hex");
}

function reviewOf(descriptor: McpToolDescriptor, stored: StoredMcpTool | undefined): McpToolReview {
  const { name } = descriptor;
  const fingerprint = toolFingerprint(descriptor);
  if (stored === undefined) {
    return { name, fingerprint, reviewState: "new", isEnabled: false, descriptor };
  }
  const { fingerprint: known, reviewState, isEnabled } = stored;
  if (known === fingerprint && reviewState !== "removed") {
    return { name, fingerprint, reviewState, isEnabled, descriptor };
  }
  // A changed or returning tool is off until the owner reviews it again.
  return { name, fingerprint, reviewState: "changed", isEnabled: false, descriptor };
}

/**
 * The review list after a discovery: every offered tool (new, unchanged or changed) and every
 * stored tool the owner once approved that the server no longer offers (removed and off). A
 * never-reviewed tool that disappears is forgotten (it comes back as new, also off), so a server
 * rotating tool names cannot grow the list without bound. Duplicate names from the server keep
 * the first one only, so a server cannot shadow a reviewed tool with a second definition.
 */
export function reconcileTools(input: {
  stored: readonly StoredMcpTool[];
  discovered: readonly McpToolDescriptor[];
}): McpToolReview[] {
  const { stored, discovered } = input;
  const seen = new Set<string>();
  const offered: McpToolReview[] = [];
  for (const descriptor of discovered) {
    const { name } = descriptor;
    if (!seen.has(name)) {
      seen.add(name);
      offered.push(
        reviewOf(
          descriptor,
          stored.find((tool) => tool.name === name),
        ),
      );
    }
  }
  const removed = stored
    .filter(({ name, reviewState }) => !seen.has(name) && reviewState !== "new")
    .map(({ name, fingerprint }) => ({
      name,
      fingerprint,
      reviewState: "removed" as const,
      isEnabled: false,
      descriptor: undefined,
    }));
  return [...offered, ...removed];
}
