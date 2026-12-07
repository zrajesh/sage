/**
 * Tool permissions chosen by the owner (design 04 section 16; PRD 03 risk levels). Responsibility:
 * read the owner's mode for a set of tools (a tool with no row follows its risk, see defaultMode) and
 * change one, refusing "allow" for sensitive tools and for tools that act outside Sage, which always
 * ask (ACT-3). Every change is audited. Public (through service.ts): toolModes, permissionRows,
 * setToolMode, canAllow, type PermissionTarget.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import type { Risk } from "./define-tool";
import { defaultMode } from "./postgres-ports";

type Mode = "off" | "ask" | "allow";

export type PermissionTarget = { id: string; risk: Risk; isActing: boolean };

export function canAllow(tool: Pick<PermissionTarget, "risk" | "isActing">): boolean {
  const { risk, isActing } = tool;
  return risk !== "sensitive" && !isActing;
}

const isMode = (value: string): value is Mode =>
  value === "off" || value === "ask" || value === "allow";

/** The effective mode of each tool, by ID. A stored "allow" the tool cannot have reads as "ask". */
export async function toolModes(
  tx: Tx,
  tools: readonly PermissionTarget[],
): Promise<Map<string, Mode>> {
  const ids = tools.map(({ id }) => id);
  const rows = await tx<{ toolId: string; mode: string }[]>`
    select tool_id as "toolId", mode from tool_permissions where tool_id = any(${ids})`;
  const stored = new Map(rows.map(({ toolId, mode }) => [toolId, mode]));
  return new Map(
    tools.map((tool) => {
      const { id, risk } = tool;
      const value = stored.get(id) ?? "";
      const mode = isMode(value) ? value : defaultMode(risk);
      return [id, mode === "allow" && !canAllow(tool) ? "ask" : mode];
    }),
  );
}

/** Each tool with the owner's mode and whether it may run automatically, for a settings list. */
export async function permissionRows(
  tx: Tx,
  tools: readonly (PermissionTarget & { label: string })[],
): Promise<{ id: string; label: string; risk: Risk; mode: Mode; canAllow: boolean }[]> {
  const modes = await toolModes(tx, tools);
  return tools.map((tool) => {
    const { id, label, risk } = tool;
    return { id, label, risk, mode: modes.get(id) ?? "ask", canAllow: canAllow(tool) };
  });
}

/** False when the mode is not allowed for this tool; nothing is stored then. */
export async function setToolMode(
  tx: Tx,
  input: { userId: string; tool: PermissionTarget; mode: Mode },
): Promise<boolean> {
  const { userId, tool, mode } = input;
  const { id: toolId } = tool;
  if (mode === "allow" && !canAllow(tool)) {
    return false;
  }
  await tx`
    insert into tool_permissions (id, user_id, tool_id, mode)
    values (${uuidv7()}, ${userId}, ${toolId}, ${mode})
    on conflict (user_id, tool_id) do update set mode = excluded.mode, updated_at = now()`;
  await tx`
    insert into audit_logs (id, user_id, actor, action, target, details)
    values (${uuidv7()}, ${userId}, 'owner', 'tool.permission_changed', ${toolId}, ${tx.json({ mode })})`;
  return true;
}
