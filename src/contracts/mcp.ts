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
