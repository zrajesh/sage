/**
 * MCP contracts shared by the API and the interface (PRD MCP; design 04 section 16). A server is
 * added by HTTPS URL with a name and optional bearer credential; the URL may carry no user name or
 * password (credentials go in the separate field, which is sealed and never returned) and no
 * fragment. Whether its address is public is checked again on every connection, not here.
 */
import { z } from "zod";

export const MCP_REVIEW_STATES = ["new", "approved", "changed", "removed"] as const;

function isAcceptableServerUrl(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  const { protocol, username, password, hash, hostname } = new URL(value);
  return (
    protocol === "https:" &&
    username === "" &&
    password === "" &&
    hash === "" &&
    hostname !== "localhost" &&
    !hostname.endsWith(".localhost")
  );
}

export const mcpServerUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine(isAcceptableServerUrl, { error: "Use an https:// address without a password in it." });

export const addMcpServerInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  url: mcpServerUrlSchema,
  credential: z.string().min(1).max(4000).optional(),
});

export type AddMcpServerInput = z.infer<typeof addMcpServerInputSchema>;

export const MCP_TOOL_EFFECTS = ["none", "act"] as const;

/** The owner's review of one tool: approve the exact version shown (by fingerprint), or switch it off. */
export const reviewMcpToolInputSchema = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("approve"),
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
    effect: z.enum(MCP_TOOL_EFFECTS),
  }),
  z.object({ decision: z.literal("off") }),
]);

export type ReviewMcpToolInput = z.infer<typeof reviewMcpToolInputSchema>;

export const mcpToolSummarySchema = z.object({
  name: z.string(),
  /** Untrusted text from the server, shown for review only. */
  description: z.string(),
  inputSchema: z.unknown(),
  fingerprint: z.string(),
  reviewState: z.enum(MCP_REVIEW_STATES),
  isEnabled: z.boolean(),
  effect: z.enum(MCP_TOOL_EFFECTS),
});

export type McpToolSummary = z.infer<typeof mcpToolSummarySchema>;

export const mcpServerSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  hasCredential: z.boolean(),
  status: z.enum(["active", "needs_attention"]),
  lastErrorCode: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
  tools: z.array(mcpToolSummarySchema),
});

export type McpServerSummary = z.infer<typeof mcpServerSummarySchema>;

export const mcpServerListSchema = z.object({ servers: z.array(mcpServerSummarySchema) });

/** Answer to adding or checking a server again; skipped tools were malformed or over the limits. */
export const mcpServerResultSchema = z.object({
  server: mcpServerSummarySchema,
  skippedTools: z.number().int().optional(),
});
