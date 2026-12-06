/**
 * Integration catalog (PRD INT, GH, GML, CAL; ADR-056). Responsibility: the fixed list of providers
 * the owner can connect, their display names, and the sources each provides with the scope a
 * source needs, and the tools each provider brings. Public: INTEGRATION_CATALOG, SOURCE_REQUIREMENTS,
 * sourcesOf(provider), TOOL_CATALOG.
 */
import {
  INTEGRATION_SOURCE_VALUES,
  type TOOL_RISK_VALUES,
  type IntegrationProviderId,
  type IntegrationSource,
} from "@/contracts/integrations";

export const INTEGRATION_CATALOG: readonly { provider: IntegrationProviderId; name: string }[] = [
  { provider: "github", name: "GitHub" },
  { provider: "google", name: "Google" },
];

export const SOURCE_REQUIREMENTS: Record<
  IntegrationSource,
  { provider: IntegrationProviderId; scope: string; label: string }
> = {
  github: { provider: "github", scope: "repositories:read", label: "Repositories" },
  gmail: { provider: "google", scope: "gmail.readonly", label: "Gmail" },
  calendar: { provider: "google", scope: "calendar.readonly", label: "Calendar" },
};

export function sourcesOf(provider: IntegrationProviderId): IntegrationSource[] {
  return INTEGRATION_SOURCE_VALUES.filter(
    (source) => SOURCE_REQUIREMENTS[source].provider === provider,
  );
}

type CatalogTool = {
  id: string;
  label: string;
  risk: (typeof TOOL_RISK_VALUES)[number];
  /** Acting tools change something outside Sage and always ask (ACT-3). */
  isActing: boolean;
};

const tool = (id: string, label: string, risk: CatalogTool["risk"]): CatalogTool => ({
  id,
  label,
  risk,
  isActing: false,
});

/** A tool that changes something outside Sage. */
const acting = (id: string, label: string, risk: CatalogTool["risk"]): CatalogTool => ({
  ...tool(id, label, risk),
  isActing: true,
});

/**
 * The tools each provider brings, for the Manage sheet. A unit test keeps this list equal to the
 * tool definitions (IDs, risk and effect), so the two cannot drift apart.
 */
export const TOOL_CATALOG: Record<IntegrationProviderId, readonly CatalogTool[]> = {
  github: [
    tool("github.list_entries", "List files and folders", "read"),
    tool("github.read_file", "Read a file", "read"),
    tool("github.list_issues", "List issues", "read"),
    tool("github.list_check_runs", "List CI checks", "read"),
    tool("github.list_pull_requests", "List pull requests", "read"),
    tool("github.list_pull_request_files", "List changed files", "read"),
    acting("github.create_issue", "Create an issue", "external_write"),
    acting("github.create_branch", "Create a branch", "external_write"),
    acting("github.create_pull_request", "Open a pull request", "external_write"),
    acting("github.merge_pull_request", "Merge a pull request", "sensitive"),
    acting("github.delete_branch", "Delete a branch", "sensitive"),
  ],
  google: [
    tool("gmail.search", "Search mail", "read"),
    tool("gmail.read_message", "Read a message", "read"),
    tool("gmail.read_thread", "Read a thread", "read"),
    tool("gmail.needs_reply", "Find mail that needs a reply", "read"),
    tool("gmail.draft_reply", "Draft a reply in Sage, when asked", "read"),
    acting("gmail.send", "Send mail", "sensitive"),
    tool("calendar.list_events", "List events", "read"),
    tool("calendar.find_conflicts", "Find conflicts", "read"),
    tool("calendar.upcoming", "Upcoming meetings", "read"),
    acting("calendar.create_event", "Create an event", "external_write"),
    acting("calendar.update_event", "Change an event", "external_write"),
    acting("calendar.cancel_event", "Cancel an event", "sensitive"),
  ],
};
