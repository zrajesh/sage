/**
 * Opening an MCP server's address and credential for one call (ADR-060). Responsibility: unseal the
 * stored credential only for the call, and mark the server as needing attention when it can no
 * longer be opened. Public: ServerRefLookup, serverRefFor.
 */
import { openSecret, SecretUnreadableError } from "@/server/platform/crypto/secret-box";
import { withOwner } from "@/server/platform/db/with-owner";
import type { McpServerRef } from "@/server/platform/mcp/types";
import { findServer, markServer, readCredential, recordAudit } from "./repository";
import type { McpDeps } from "./service";

export type ServerRefLookup =
  | { status: "ok"; ref: McpServerRef }
  | { status: "not_found"; ref?: never }
  | { status: "credential_unreadable"; ref?: never };

/**
 * The address and opened credential of a server, for one call. A credential that can no longer be
 * opened (key rotated away, damaged record) marks the server as needing attention (audited), so the
 * owner sees why its tools stopped.
 */
export async function serverRefFor(
  deps: Pick<McpDeps, "db" | "userId" | "keyring" | "now">,
  serverId: string,
): Promise<ServerRefLookup> {
  const { db, userId, keyring, now } = deps;
  return await withOwner(db, userId, async (tx) => {
    const server = await findServer(tx, serverId);
    if (server === undefined) {
      return { status: "not_found" as const };
    }
    const sealed = await readCredential(tx, serverId);
    try {
      const credential =
        sealed === undefined ? undefined : openSecret(keyring, { ...sealed, recordId: serverId });
      return { status: "ok" as const, ref: { url: server.url, credential } };
    } catch (error) {
      if (!(error instanceof SecretUnreadableError)) {
        throw error;
      }
      const code = "credential_unreadable";
      await markServer(tx, { serverId, errorCode: code, now: now() });
      await recordAudit(tx, {
        userId,
        action: "mcp.discovery_failed",
        serverId,
        details: { code },
      });
      return { status: code };
    }
  });
}
