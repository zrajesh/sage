/**
 * Browser action contracts shared by the API and the interface (ADV-3, ADR-087): the sites Sage may
 * open and fill in forms on during background work. The server checks each entry; the interface
 * shows which ones it refused. Public: browserSitesSchema, BrowserSites, MAX_BROWSER_SITES,
 * browserSitesErrorSchema, toolSwitchListSchema (the owner's tool switches: sandbox and browser
 * tools, ADR-088, and chat tools, ADR-130; a single change answers with integrationToolResultSchema).
 */
import { z } from "zod";
import { integrationToolSchema } from "./integrations";

export const MAX_BROWSER_SITES = 10;

export const browserSitesSchema = z.object({
  allowedHosts: z.array(z.string().min(1).max(300)).max(MAX_BROWSER_SITES),
});
export type BrowserSites = z.infer<typeof browserSitesSchema>;

/** The details of a refused list: the entries that can never be allowed. */
export const browserSitesErrorSchema = z.object({
  error: z.object({
    message: z.string(),
    details: z.object({ invalid: z.array(z.string()).optional() }),
  }),
});

/** The sandbox and browser tools with the owner's mode for each (Off, Ask, Automatic). */
export const toolSwitchListSchema = z.object({ tools: z.array(integrationToolSchema) });
