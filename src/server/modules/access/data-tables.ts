/**
 * Which of the owner's tables the data export (ACC-5) holds, and why the rest are left out
 * (ADR-097). Every table with a `user_id` column must appear in exactly one of the two lists; an
 * integration test reads the live schema and fails when a new table is in neither.
 * Public: EXPORT_TABLES, LEFT_OUT_TABLES.
 */

export type ExportTable = { name: string; omit?: readonly string[] };

/** Exported table by table; `omit` drops secret columns (token hashes, sealed credentials, keys). */
export const EXPORT_TABLES: readonly ExportTable[] = [
  { name: "user_profiles" },
  { name: "user_settings" },
  { name: "sessions", omit: ["token_hash"] },
  { name: "conversations" },
  { name: "conversation_messages" },
  { name: "conversation_summaries" },
  { name: "memories" },
  { name: "memory_sources" },
  { name: "knowledge_collections" },
  { name: "documents" },
  { name: "document_versions" },
  { name: "document_chunks" },
  { name: "projects" },
  { name: "project_activities" },
  { name: "project_decisions" },
  { name: "project_milestones" },
  { name: "project_risks" },
  { name: "tasks" },
  { name: "task_comments" },
  { name: "task_dependencies" },
  { name: "task_events" },
  { name: "workflow_records" },
  { name: "automation_definitions" },
  { name: "automation_runs" },
  { name: "agent_runs" },
  { name: "agent_steps" },
  { name: "approval_requests" },
  { name: "tool_executions" },
  { name: "tool_permissions" },
  { name: "usage_records" },
  { name: "audit_logs" },
  { name: "notifications" },
  { name: "notification_rules" },
  { name: "notification_deliveries" },
  { name: "push_subscriptions", omit: ["p256dh", "auth"] },
  { name: "integration_accounts" },
  { name: "github_repositories" },
  { name: "webhook_events" },
  {
    name: "mcp_servers",
    omit: ["credential_ciphertext", "credential_nonce", "credential_key_version"],
  },
  { name: "mcp_tools" },
  { name: "research_reports" },
  { name: "briefings" },
  { name: "shopping_runs" },
  { name: "price_checks" },
  { name: "suggestions" },
  { name: "suggestion_scans" },
];

/** Owner tables deliberately not exported, with the reason written into the archive's manifest. */
export const LEFT_OUT_TABLES: readonly { name: string; reason: string }[] = [
  {
    name: "integration_credentials",
    reason: "Sealed access tokens for connected accounts; reconnect instead.",
  },
  {
    name: "memory_embeddings",
    reason: "Search vectors computed from memories; rebuilt on import.",
  },
  {
    name: "document_embeddings",
    reason: "Search vectors computed from document passages; rebuilt on re-index.",
  },
  { name: "idempotency_keys", reason: "Short-lived records that stop a request running twice." },
];
