/**
 * Tool executor ports on Postgres. Responsibility: the executor's owner-scoped ports: permission
 * modes from tool_permissions (a tool with no row follows its risk: reads and internal writes run,
 * PRD 03 "automatic, undoable, logged"; anything else asks), single-use approvals, and an audit row
 * for every outcome. A tool that reads a connected source runs only while that integration is
 * connected, healthy and granted the source's scope (ACT-4, ADR-056). Outside writes are kept in
 * tool_executions by idempotency key (ADR-063).
 * Public (through service.ts): postgresPorts(input), defaultMode(risk).
 */
import { consumeApproval } from "@/server/modules/approvals/service";
import { isSourceEnabled } from "@/server/modules/integrations/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { toJsonValue } from "@/server/platform/db/json";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
import type { Risk } from "./define-tool";
import type { WriteKey, WriteLedger } from "./outside-writes";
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
      const { userId, runId, toolId, outcome, ...details } = event;
      await withOwner(
        db,
        userId,
        (tx) => tx`
          insert into audit_logs (id, user_id, actor, action, target, details)
          values (${uuidv7()}, ${userId}, 'agent', ${`tool.${outcome}`}, ${toolId}, ${tx.json({ runId, ...details })})`,
      );
    },
    onAuditFailure: ({ toolId, outcome }) => {
      log("error", "tools.audit_failed", { toolId, outcome });
    },
    writes: postgresWriteLedger(db),
    onWriteRecordFailure: ({ toolId, runId }) => {
      log("error", "tools.write_record_failed", { toolId, runId });
    },
  };
}

type ExecutionRow = { status: string; input_hash: Buffer; result: unknown };

function postgresWriteLedger(db: Db): WriteLedger {
  return {
    find: async (key: WriteKey) => {
      const { userId, toolId, idempotencyKey, inputHash } = key;
      const rows = await withOwner(
        db,
        userId,
        (tx) => tx<ExecutionRow[]>`
          select status, input_hash, result from tool_executions
          where tool_id = ${toolId} and idempotency_key = ${idempotencyKey}`,
      );
      const row = rows[0];
      if (row === undefined || row.status === "failed") {
        return { state: "none" };
      }
      const { status, input_hash: storedHash, result } = row;
      return status === "succeeded" && storedHash.equals(inputHash)
        ? { state: "succeeded", output: result }
        : { state: "in_doubt" };
    },
    // A failed write (the provider refused) may be claimed again for the same input.
    claim: async (key: WriteKey) => {
      const { userId, runId, toolId, idempotencyKey, inputHash } = key;
      const rows = await withOwner(
        db,
        userId,
        (tx) => tx`
          insert into tool_executions (id, user_id, run_id, tool_id, idempotency_key, input_hash)
          values (${uuidv7()}, ${userId}, ${runId}, ${toolId}, ${idempotencyKey}, ${inputHash})
          on conflict (user_id, tool_id, idempotency_key) do update
            set status = 'started', result = null, error_category = null, updated_at = now()
            where tool_executions.status = 'failed'
              and tool_executions.input_hash = excluded.input_hash
          returning id`,
      );
      return rows.length > 0;
    },
    settle: async (key: WriteKey, outcome) => {
      const { userId, toolId, idempotencyKey } = key;
      const { status } = outcome;
      const result = status === "succeeded" ? outcome.output : null;
      await withOwner(
        db,
        userId,
        (tx) => tx`
          update tool_executions
          set status = ${status}, result = ${tx.json(toJsonValue(result))}, updated_at = now()
          where tool_id = ${toolId} and idempotency_key = ${idempotencyKey}`,
      );
    },
  };
}
