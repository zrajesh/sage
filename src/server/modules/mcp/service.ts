/**
 * MCP servers (PRD MCP; architecture 06 section 4 item 8; ADR-060). Responsibility: add a remote
 * server (its tools are discovered first, so an unreachable server or refused credential is never
 * saved), discover again and reconcile with the review list, record the owner's review of one tool,
 * remove a server, and list servers with their tools. The credential is sealed before it reaches the
 * database and is never returned. Tool names, descriptions and schemas are untrusted: a tool runs
 * only after the owner approved exactly the version shown. Public: McpDeps, MAX_MCP_SERVERS,
 * listMcpServers, addMcpServer, refreshMcpServer, reviewMcpTool, removeMcpServer, serverRefFor,
 * enabledMcpTools.
 */
import type { AddMcpServerInput, McpServerSummary, ReviewMcpToolInput } from "@/contracts/mcp";
import { openSecret, sealSecret, type Keyring } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { ProviderError } from "@/server/platform/errors";
import type { McpClient, McpServerRef, McpToolDescriptor } from "@/server/platform/mcp/types";
import {
  countServers,
  deleteServer,
  findServer,
  insertServer,
  listServers,
  listTools,
  markServer,
  readCredential,
  recordAudit,
  replaceTools,
  setToolReview,
  lockServer,
  lockServerList,
  type ServerRow,
  type ToolRow,
} from "./repository";
import { reconcileTools } from "./review";

export const MAX_MCP_SERVERS = 20;
const MAX_TOOLS_PER_SERVER = 100;
const MAX_DESCRIPTION_CHARS = 4000;
const MAX_SCHEMA_CHARS = 20_000;
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/u;
const DISCOVERY_TIMEOUT_MS = 15_000;

export type McpDeps = {
  db: Db;
  userId: string;
  client: McpClient;
  keyring: Keyring;
  now: () => Date;
};

type FailureCode = "unreachable" | "credential_refused" | "invalid_answer";

/** code is null exactly when the discovery worked. */
type Discovery = { code: FailureCode | null; tools: McpToolDescriptor[]; skipped: number };

export type AddResult =
  | { status: "ok"; server: McpServerSummary; skippedTools: number }
  | { status: "duplicate" | "too_many" }
  | { status: "failed"; code: FailureCode };

export type RefreshResult =
  | { status: "ok"; server: McpServerSummary; skippedTools: number }
  | { status: "not_found" }
  | { status: "failed"; code: FailureCode };

export type ReviewResult =
  { status: "ok"; server: McpServerSummary } | { status: "not_found" | "stale" };

function summaryOf(server: ServerRow, tools: readonly ToolRow[]): McpServerSummary {
  const { id, name, url, hasCredential, status, lastErrorCode, lastCheckedAt } = server;
  return {
    id,
    name,
    url,
    hasCredential,
    status,
    lastErrorCode,
    lastCheckedAt: lastCheckedAt?.toISOString() ?? null,
    tools: tools
      .filter(({ serverId }) => serverId === id)
      .map(
        ({
          name: toolName,
          description,
          inputSchema,
          fingerprint,
          reviewState,
          isEnabled,
          effect,
        }) => ({
          name: toolName,
          description,
          inputSchema,
          fingerprint,
          reviewState,
          isEnabled,
          effect,
        }),
      ),
  };
}

export async function listMcpServers(tx: Tx): Promise<McpServerSummary[]> {
  const [servers, tools] = [await listServers(tx), await listTools(tx)];
  return servers.map((server) => summaryOf(server, tools));
}

async function summaryFor(tx: Tx, serverId: string): Promise<McpServerSummary | undefined> {
  const server = await findServer(tx, serverId);
  return server === undefined ? undefined : summaryOf(server, await listTools(tx, serverId));
}

/** Tools Sage can store and show: well-formed names, bounded text; the rest are skipped. */
function acceptable(tools: readonly McpToolDescriptor[]): McpToolDescriptor[] {
  return tools
    .filter(({ name, description, inputSchema }) => {
      const schema = JSON.stringify(inputSchema ?? null);
      return (
        typeof name === "string" &&
        TOOL_NAME.test(name) &&
        typeof description === "string" &&
        description.length <= MAX_DESCRIPTION_CHARS &&
        schema.length <= MAX_SCHEMA_CHARS
      );
    })
    .slice(0, MAX_TOOLS_PER_SERVER);
}

function failureCode(error: unknown): FailureCode {
  return error instanceof ProviderError && error.code === "revoked"
    ? "credential_refused"
    : "unreachable";
}

/** Every server call gets a deadline (coding standards 6). */
async function discover(client: McpClient, ref: McpServerRef): Promise<Discovery> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new ProviderError("timeout", "MCP server did not answer in time", true));
    }, DISCOVERY_TIMEOUT_MS);
  });
  try {
    const offered = await Promise.race([client.listTools(ref), deadline]);
    if (!Array.isArray(offered)) {
      return { code: "invalid_answer", tools: [], skipped: 0 };
    }
    const tools = acceptable(offered);
    return { code: null, tools, skipped: offered.length - tools.length };
  } catch (error) {
    return { code: failureCode(error), tools: [], skipped: 0 };
  } finally {
    clearTimeout(timer);
  }
}

function reviewRows(stored: readonly ToolRow[], discovered: readonly McpToolDescriptor[]) {
  return reconcileTools({ stored, discovered }).map((review) => {
    const { name, fingerprint, reviewState, isEnabled, descriptor } = review;
    const previous = stored.find((tool) => tool.name === name);
    const { description = "", inputSchema = {} } = descriptor ?? previous ?? {};
    const isKept = reviewState === "approved" && previous !== undefined;
    return {
      name,
      fingerprint,
      reviewState,
      isEnabled,
      effect: isKept ? previous.effect : "act",
      description,
      inputSchema,
    } as const;
  });
}

export async function addMcpServer(deps: McpDeps, input: AddMcpServerInput): Promise<AddResult> {
  const { db, userId, client, keyring, now } = deps;
  const { name, url, credential } = input;
  if ((await withOwner(db, userId, countServers)) >= MAX_MCP_SERVERS) {
    return { status: "too_many" };
  }
  const { code, tools, skipped } = await discover(client, { url, credential });
  if (code !== null) {
    return { status: "failed", code };
  }
  const id = uuidv7();
  const sealed =
    credential === undefined
      ? undefined
      : sealSecret(keyring, { recordId: id, plaintext: credential });
  const at = now();
  return await withOwner(db, userId, async (tx) => {
    await lockServerList(tx, userId);
    if ((await countServers(tx)) >= MAX_MCP_SERVERS) {
      return { status: "too_many" as const };
    }
    if (!(await insertServer(tx, { id, userId, name, url, sealed, now: at }))) {
      return { status: "duplicate" as const };
    }
    await replaceTools(tx, { userId, serverId: id, tools: reviewRows([], tools) });
    await recordAudit(tx, {
      userId,
      action: "mcp.server_added",
      serverId: id,
      details: { tools: tools.length, skipped, hasCredential: sealed !== undefined },
    });
    const server = await summaryFor(tx, id);
    if (server === undefined) {
      throw new Error("MCP server vanished inside its own transaction");
    }
    return { status: "ok" as const, server, skippedTools: skipped };
  });
}

/** The address and opened credential of a server, for one call; undefined when it is gone. */
export async function serverRefFor(
  deps: Pick<McpDeps, "db" | "userId" | "keyring">,
  serverId: string,
): Promise<McpServerRef | undefined> {
  const { db, userId, keyring } = deps;
  return await withOwner(db, userId, async (tx) => {
    const server = await findServer(tx, serverId);
    if (server === undefined) {
      return undefined;
    }
    const sealed = await readCredential(tx, serverId);
    const credential =
      sealed === undefined ? undefined : openSecret(keyring, { ...sealed, recordId: serverId });
    return { url: server.url, credential };
  });
}

/** Discovers again: new tools start off, a changed tool is switched off until reviewed again. */
export async function refreshMcpServer(deps: McpDeps, serverId: string): Promise<RefreshResult> {
  const { db, userId, client, now } = deps;
  const ref = await serverRefFor(deps, serverId);
  if (ref === undefined) {
    return { status: "not_found" };
  }
  const { code, tools, skipped } = await discover(client, ref);
  return await withOwner(db, userId, async (tx) => {
    if (!(await lockServer(tx, serverId))) {
      return { status: "not_found" as const };
    }
    if (code !== null) {
      await markServer(tx, { serverId, errorCode: code, now: now() });
      await recordAudit(tx, {
        userId,
        action: "mcp.discovery_failed",
        serverId,
        details: { code },
      });
      return { status: "failed" as const, code };
    }
    const rows = reviewRows(await listTools(tx, serverId), tools);
    await replaceTools(tx, { userId, serverId, tools: rows });
    await markServer(tx, { serverId, errorCode: null, now: now() });
    const changed = rows.filter(({ reviewState }) => reviewState === "changed").length;
    await recordAudit(tx, {
      userId,
      action: "mcp.discovered",
      serverId,
      details: { tools: tools.length, changed, skipped },
    });
    const server = await summaryFor(tx, serverId);
    return server === undefined
      ? { status: "not_found" as const }
      : { status: "ok" as const, server, skippedTools: skipped };
  });
}

export async function reviewMcpTool(
  deps: Pick<McpDeps, "db" | "userId">,
  input: { serverId: string; name: string; review: ReviewMcpToolInput },
): Promise<ReviewResult> {
  const { db, userId } = deps;
  const { serverId, name, review } = input;
  return await withOwner(db, userId, async (tx) => {
    if (!(await lockServer(tx, serverId))) {
      return { status: "not_found" as const };
    }
    const isKnown = (await listTools(tx, serverId)).some((tool) => tool.name === name);
    if (!isKnown) {
      return { status: "not_found" as const };
    }
    if (!(await setToolReview(tx, { serverId, name, ...review }))) {
      return { status: "stale" as const };
    }
    const { decision } = review;
    const effect = decision === "approve" ? review.effect : "none";
    const details = { tool: name, decision, effect };
    await recordAudit(tx, { userId, action: "mcp.tool_reviewed", serverId, details });
    const server = await summaryFor(tx, serverId);
    return server === undefined
      ? { status: "not_found" as const }
      : { status: "ok" as const, server };
  });
}

export async function removeMcpServer(
  deps: Pick<McpDeps, "db" | "userId">,
  serverId: string,
): Promise<boolean> {
  const { db, userId } = deps;
  return await withOwner(db, userId, async (tx) => {
    if (!(await deleteServer(tx, serverId))) {
      return false;
    }
    await recordAudit(tx, { userId, action: "mcp.server_removed", serverId, details: {} });
    return true;
  });
}

/** Approved and switched-on tools of every healthy server, for the tool registry. */
export async function enabledMcpTools(tx: Tx): Promise<ToolRow[]> {
  const active = new Set(
    (await listServers(tx)).filter(({ status }) => status === "active").map(({ id }) => id),
  );
  return (await listTools(tx)).filter(
    ({ serverId, isEnabled, reviewState }) =>
      isEnabled && reviewState === "approved" && active.has(serverId),
  );
}
