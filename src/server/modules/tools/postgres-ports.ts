/**
 * Tool executor ports on Postgres. Responsibility: the executor's owner-scoped ports: permission
 * modes from tool_permissions (a tool with no row follows its risk: reads and internal writes run,
 * PRD 03 "automatic, undoable, logged"; anything else asks), single-use approvals, and an audit row
 * for every outcome. A tool that reads a connected source runs only while that integration is
 * connected, healthy and granted the source's scope (ACT-4, ADR-056).
 * Public (through service.ts): postgresPorts(input), defaultMode(risk).
 */
import { consumeApproval } from "@/server/modules/approvals/service";
import { isSourceEnabled } from "@/server/modules/integrations/service";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
import type { Risk } from "./define-tool";
import type { ToolRegistry } from "./registry";
import type { AuditEvent, ExecutorPorts, PermissionMode } from "./service";

const MODES: readonly PermissionMode[] = ["off", "ask", "allow"];

export function defaultMode(risk: Risk): PermissionMode {
  return risk === "read" || risk === "internal_write" ? "allow" : "ask";
}

const asMode = (value: string | undefined, risk: Risk): PermissionMode =>
  MODES.find((mode) => mode === value) ?? defaultMode(risk);

export function postgresPorts(input: { db: Db; registry: ToolRegistry }): ExecutorPorts {
  const { db, registry } = input;
  return {
    registry,
    permissions: {
      modeFor: async (userId, toolId) => {
        const risk = registry.get(toolId)?.risk ?? "sensitive";
        const rows = await withOwner(
          db,
          userId,
          (tx) => tx<{ mode: string }[]>`
            select mode from tool_permissions where tool_id = ${toolId}`,
        );
        return asMode(rows[0]?.mode, risk);
      },
    },
    sources: {
      isEnabled: async (userId, source) =>
        await withOwner(db, userId, (tx) => isSourceEnabled(tx, source)),
    },
    approvals: {
      consume: async ({ userId, runId, actionHash }) =>
        await withOwner(db, userId, (tx) =>
          consumeApproval(tx, { runId, actionHash, now: new Date() }),
        ),
    },
    audit: async (event: AuditEvent) => {
      const { userId, runId, toolId, outcome } = event;
      await withOwner(
        db,
        userId,
        (tx) => tx`
          insert into audit_logs (id, user_id, actor, action, target, details)
          values (${uuidv7()}, ${userId}, 'agent', ${`tool.${outcome}`}, ${toolId}, ${tx.json({ runId })})`,
      );
    },
    onAuditFailure: ({ toolId, outcome }) => {
      log("error", "tools.audit_failed", { toolId, outcome });
    },
  };
}
