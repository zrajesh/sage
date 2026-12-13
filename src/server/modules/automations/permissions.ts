/**
 * Automation permissions at run time (AUT-2, ADR-119). Responsibility: say whether a stored
 * automation still has every permission its trigger and action need; a row that breaks a contract
 * has none. Public: isPermitted.
 */
import { automationActionSchema, automationTriggerSchema } from "@/contracts/automations";
import {
  automationPermissionsSchema,
  missingPermissions,
  requiredPermissions,
} from "@/contracts/automation-permissions";

export function isPermitted(row: {
  trigger: unknown;
  action: unknown;
  permissions: unknown;
}): boolean {
  const { trigger, action, permissions } = row;
  const { success: isTrigger, data: parsedTrigger } = automationTriggerSchema.safeParse(trigger);
  const { success: isAction, data: parsedAction } = automationActionSchema.safeParse(action);
  const { success: isGranted, data: granted } = automationPermissionsSchema.safeParse(permissions);
  if (!isTrigger || !isAction || !isGranted) return false;
  const needed = requiredPermissions({ trigger: parsedTrigger, action: parsedAction });
  return missingPermissions(needed, granted).length === 0;
}
