/**
 * MCP repository (ADR-060). Responsibility: SQL for MCP servers, their sealed credential and their
 * reviewed tools, inside the caller's owner-scoped transaction. The credential columns are read
 * only by readCredential. Public: ServerRow, ToolRow, countServers, listServers, findServer,
 * lockServer, lockServerList,
 * insertServer, markServer, deleteServer, listTools, replaceTools, setToolReview, readCredential,
 * recordAudit.
 */
import type { Sealed } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { toJsonValue } from "@/server/platform/db/json";
import type { Tx } from "@/server/platform/db/tx";
import type { McpReviewState } from "./review";

export type ServerRow = {
  id: string;
  name: string;
  url: string;
  hasCredential: boolean;
  status: "active" | "needs_attention";
  lastErrorCode: string | null;
  lastCheckedAt: Date | null;
};

export type ToolRow = {
  serverId: string;
  name: string;
  description: string;
  inputSchema: unknown;
  fingerprint: string;
  reviewState: McpReviewState;
  isEnabled: boolean;
  effect: "none" | "act";
};

const SERVER_COLUMNS = `id, name, url, credential_ciphertext is not null as "hasCredential", status,
  last_error_code as "lastErrorCode", last_checked_at as "lastCheckedAt"`;
const TOOL_COLUMNS = `server_id as "serverId", name, description, input_schema as "inputSchema",
  fingerprint, review_state as "reviewState", is_enabled as "isEnabled", effect`;

export async function countServers(tx: Tx): Promise<number> {
  const rows = await tx<{ count: number }[]>`select count(*)::int as count from mcp_servers`;
  return rows[0]?.count ?? 0;
}

export async function listServers(tx: Tx): Promise<ServerRow[]> {
  return await tx<ServerRow[]>`
    select ${tx.unsafe(SERVER_COLUMNS)} from mcp_servers order by created_at, id`;
}

export async function findServer(tx: Tx, serverId: string): Promise<ServerRow | undefined> {
  const rows = await tx<ServerRow[]>`
    select ${tx.unsafe(SERVER_COLUMNS)} from mcp_servers where id = ${serverId}`;
  return rows[0];
}

/**
 * Locks a server row for the rest of the transaction, so a refresh and the owner's review of the
 * same server cannot interleave (a refresh never writes back a tool the owner just switched off).
 * False when the server does not exist.
 */
export async function lockServer(tx: Tx, serverId: string): Promise<boolean> {
  const rows = await tx`select id from mcp_servers where id = ${serverId} for update`;
  return rows.length === 1;
}

/** Serialises adding servers for one owner, so the server cap holds under concurrent adds. */
export async function lockServerList(tx: Tx, userId: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`mcp_servers:${userId}`}, 0))`;
}

/** False when the owner already added a server at this URL. */
export async function insertServer(
  tx: Tx,
  input: {
    id: string;
    userId: string;
    name: string;
    url: string;
    sealed: Sealed | undefined;
    now: Date;
  },
): Promise<boolean> {
  const { id, userId, name, url, sealed, now } = input;
  const { ciphertext = null, nonce = null, keyVersion = null } = sealed ?? {};
  const rows = await tx`
    insert into mcp_servers (id, user_id, name, url, status, last_checked_at,
      credential_ciphertext, credential_nonce, credential_key_version)
    values (${id}, ${userId}, ${name}, ${url}, 'active', ${now},
      ${ciphertext}, ${nonce}, ${keyVersion})
    on conflict (user_id, url) do nothing returning id`;
  return rows.length === 1;
}

export async function markServer(
  tx: Tx,
  input: { serverId: string; errorCode: string | null; now: Date },
): Promise<void> {
  const { serverId, errorCode, now } = input;
  const status = errorCode === null ? "active" : "needs_attention";
  await tx`
    update mcp_servers set status = ${status}, last_error_code = ${errorCode},
      last_checked_at = ${now}, updated_at = now()
    where id = ${serverId}`;
}

export async function deleteServer(tx: Tx, serverId: string): Promise<boolean> {
  const rows = await tx`delete from mcp_servers where id = ${serverId} returning id`;
  return rows.length === 1;
}

/** Tools of one server, or of every server when no ID is given. */
export async function listTools(tx: Tx, serverId?: string): Promise<ToolRow[]> {
  const filter = serverId === undefined ? tx`` : tx`where server_id = ${serverId}`;
  return await tx<ToolRow[]>`
    select ${tx.unsafe(TOOL_COLUMNS)} from mcp_tools ${filter} order by server_id, name`;
}

/** Writes the reconciled review list of one server; tools no longer listed are deleted. */
export async function replaceTools(
  tx: Tx,
  input: { userId: string; serverId: string; tools: readonly Omit<ToolRow, "serverId">[] },
): Promise<void> {
  const { userId, serverId, tools } = input;
  const names = tools.map(({ name }) => name);
  await tx`delete from mcp_tools where server_id = ${serverId} and not (name = any(${names}))`;
  for (const tool of tools) {
    const { name, description, inputSchema, fingerprint, reviewState, isEnabled, effect } = tool;
    await tx`
      insert into mcp_tools (id, user_id, server_id, name, description, input_schema, fingerprint,
        review_state, is_enabled, effect)
      values (${uuidv7()}, ${userId}, ${serverId}, ${name}, ${description},
        ${tx.json(toJsonValue(inputSchema))}, ${fingerprint}, ${reviewState},
        ${isEnabled}, ${effect})
      on conflict (server_id, name) do update set description = excluded.description,
        input_schema = excluded.input_schema, fingerprint = excluded.fingerprint,
        review_state = excluded.review_state, is_enabled = excluded.is_enabled,
        effect = excluded.effect, updated_at = now()`;
  }
}

/**
 * Approves a tool only while its stored fingerprint is still the one the owner reviewed, or
 * switches it off. False when nothing matched (unknown tool, or it changed since it was shown).
 */
export async function setToolReview(
  tx: Tx,
  input:
    | {
        serverId: string;
        name: string;
        decision: "approve";
        fingerprint: string;
        effect: "none" | "act";
      }
    | { serverId: string; name: string; decision: "off" },
): Promise<boolean> {
  const { serverId, name } = input;
  if (input.decision === "off") {
    const rows = await tx`
      update mcp_tools set is_enabled = false, updated_at = now()
      where server_id = ${serverId} and name = ${name} returning id`;
    return rows.length === 1;
  }
  const { fingerprint, effect } = input;
  const rows = await tx`
    update mcp_tools set review_state = 'approved', is_enabled = true, effect = ${effect},
      updated_at = now()
    where server_id = ${serverId} and name = ${name} and fingerprint = ${fingerprint}
      and review_state <> 'removed'
    returning id`;
  return rows.length === 1;
}

export async function readCredential(tx: Tx, serverId: string): Promise<Sealed | undefined> {
  const rows = await tx<
    { ciphertext: Buffer | null; nonce: Buffer | null; keyVersion: number | null }[]
  >`
    select credential_ciphertext as ciphertext, credential_nonce as nonce,
      credential_key_version as "keyVersion"
    from mcp_servers where id = ${serverId}`;
  const { ciphertext = null, nonce = null, keyVersion = null } = rows[0] ?? {};
  if (ciphertext === null || nonce === null || keyVersion === null) {
    return undefined;
  }
  return { ciphertext, nonce, keyVersion };
}

/** History: one audit row per add, discovery, review and removal. Never holds the credential. */
export async function recordAudit(
  tx: Tx,
  input: {
    userId: string;
    action: string;
    serverId: string;
    details: Record<string, string | number | boolean>;
  },
): Promise<void> {
  const { userId, action, serverId, details } = input;
  await tx`
    insert into audit_logs (id, user_id, actor, action, target, details)
    values (${uuidv7()}, ${userId}, 'owner', ${action}, ${serverId}, ${tx.json(details)})`;
}
