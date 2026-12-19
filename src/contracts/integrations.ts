/**
 * Integration contracts shared by the API and the interface (PRD INT; design 04 section 16;
 * ADR-056). A summary never carries credentials: only who the account is, the granted scopes,
 * health and which sources (the reading permissions tools declare, ACT-4) are usable.
 */
import * as z from "zod/mini";

export const INTEGRATION_PROVIDER_VALUES = ["github", "google"] as const;
export type IntegrationProviderId = (typeof INTEGRATION_PROVIDER_VALUES)[number];
export const integrationProviderSchema = z.enum(INTEGRATION_PROVIDER_VALUES);

/** Sources a tool can declare; each needs its provider connected with the named scope. */
export const INTEGRATION_SOURCE_VALUES = ["github", "gmail", "calendar"] as const;
export type IntegrationSource = (typeof INTEGRATION_SOURCE_VALUES)[number];

export const INTEGRATION_STATUS_VALUES = ["not_connected", "connected", "needs_reconnect"] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUS_VALUES)[number];

export type IntegrationSourceState = { id: IntegrationSource; label: string; isAvailable: boolean };

export type IntegrationSummary = {
  provider: IntegrationProviderId;
  name: string;
  status: IntegrationStatus;
  accountLabel: string | null;
  scopes: string[];
  connectedAt: string | null;
  lastCheckedAt: string | null;
  /** Stable code of the last failure (for example "revoked"), null when healthy. */
  lastErrorCode: string | null;
  sources: IntegrationSourceState[];
};

export type IntegrationList = { integrations: IntegrationSummary[] };

export type IntegrationHealth = {
  provider: IntegrationProviderId;
  status: IntegrationStatus;
  lastErrorCode: string | null;
};

export type DisconnectResult = {
  provider: IntegrationProviderId;
  /** False when the provider could not be reached: the owner should also revoke access there. */
  isRevokedAtProvider: boolean;
};

/** Values for `?connected=` and `?error=` on the page the callback returns to. */
export const CONNECT_ERROR_VALUES = ["denied", "expired", "unavailable"] as const;
export type ConnectError = (typeof CONNECT_ERROR_VALUES)[number];

const integrationSummarySchema = z.object({
  provider: integrationProviderSchema,
  name: z.string(),
  status: z.enum(INTEGRATION_STATUS_VALUES),
  accountLabel: z.nullable(z.string()),
  scopes: z.array(z.string()),
  connectedAt: z.nullable(z.string()),
  lastCheckedAt: z.nullable(z.string()),
  lastErrorCode: z.nullable(z.string()),
  sources: z.array(
    z.object({
      id: z.enum(INTEGRATION_SOURCE_VALUES),
      label: z.string(),
      isAvailable: z.boolean(),
    }),
  ),
}) satisfies z.ZodMiniType<IntegrationSummary>;

export const integrationListSchema = z.object({
  integrations: z.array(integrationSummarySchema),
}) satisfies z.ZodMiniType<IntegrationList>;

export const disconnectResultSchema = z.object({
  provider: integrationProviderSchema,
  isRevokedAtProvider: z.boolean(),
}) satisfies z.ZodMiniType<DisconnectResult>;

/** A tool's permission (design 04 section 16): off, ask every time, or automatic where allowed. */
export const TOOL_PERMISSION_MODE_VALUES = ["off", "ask", "allow"] as const;
export type ToolPermissionMode = (typeof TOOL_PERMISSION_MODE_VALUES)[number];

export const TOOL_RISK_VALUES = ["read", "internal_write", "external_write", "sensitive"] as const;

export const integrationToolSchema = z.object({
  id: z.string(),
  label: z.string(),
  risk: z.enum(TOOL_RISK_VALUES),
  mode: z.enum(TOOL_PERMISSION_MODE_VALUES),
  /** False for sensitive tools and tools that act outside Sage: they always ask (ACT-3). */
  canAllow: z.boolean(),
});

export type IntegrationTool = z.infer<typeof integrationToolSchema>;

const historyEntrySchema = z.object({
  id: z.string(),
  at: z.string(),
  action: z.string(),
  target: z.string(),
});

export type IntegrationHistoryEntry = z.infer<typeof historyEntrySchema>;

/** What the Manage sheet shows besides the summary: tool permissions and recent history. */
export const integrationManageSchema = z.object({
  tools: z.array(integrationToolSchema),
  history: z.array(historyEntrySchema),
});

export type IntegrationManage = z.infer<typeof integrationManageSchema>;

export const toolPermissionInputSchema = z.object({ mode: z.enum(TOOL_PERMISSION_MODE_VALUES) });

export const integrationToolResultSchema = z.object({ tool: integrationToolSchema });
