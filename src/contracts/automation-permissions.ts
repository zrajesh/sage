/**
 * Automation permissions shared by the API and the interface (AUT-2; design 04 section 15;
 * ADR-119): what each trigger and action needs, and their names in the owner's words.
 */
import * as z from "zod/mini";
import type { AutomationAction, AutomationTrigger } from "@/contracts/automations";

/**
 * What an automation may do on the owner's behalf (AUT-2, ADR-119). Each trigger and action needs
 * some of these; the owner grants them per automation in the editor's "Then" section, an automation
 * cannot be active while one it needs is off, and a run whose permission is off is skipped.
 */
export const AUTOMATION_PERMISSION_VALUES = [
  "read_mail",
  "read_calendar",
  "read_github",
  "read_web",
  "create_tasks",
  "save_to_knowledge",
] as const;
export type AutomationPermission = (typeof AUTOMATION_PERMISSION_VALUES)[number];

export const PERMISSION_LABELS: Record<AutomationPermission, string> = {
  read_mail: "Read your mail",
  read_calendar: "Read your calendar",
  read_github: "Read activity in your GitHub repositories",
  read_web: "Read web pages",
  create_tasks: "Create tasks",
  save_to_knowledge: "Save reports in Knowledge",
};

export const automationPermissionsSchema = z
  .array(z.enum(AUTOMATION_PERMISSION_VALUES))
  .check(z.maxLength(AUTOMATION_PERMISSION_VALUES.length));

function triggerNeeds(trigger: AutomationTrigger): AutomationPermission[] {
  if (trigger.type !== "event") return [];
  const { event } = trigger;
  if (event === "important_mail") return ["read_mail"];
  if (event === "upcoming_meeting") return ["read_calendar"];
  if (event === "github_activity") return ["read_github"];
  return [];
}

function actionNeeds(action: AutomationAction): AutomationPermission[] {
  if (action.type === "create_task") return ["create_tasks"];
  if (action.type === "research") return ["read_web", "save_to_knowledge"];
  if (action.type === "price_watch") return ["read_web"];
  const { kind } = action;
  return kind === "daily" ? ["read_mail", "read_calendar"] : [];
}

/** The permissions a trigger and action need, in the order the editor lists them. */
export function requiredPermissions(input: {
  trigger: AutomationTrigger;
  action: AutomationAction;
}): AutomationPermission[] {
  const { trigger, action } = input;
  const needed = new Set([...triggerNeeds(trigger), ...actionNeeds(action)]);
  return AUTOMATION_PERMISSION_VALUES.filter((permission) => needed.has(permission));
}

/** The needed permissions that are not granted, in the editor's order. */
export function missingPermissions(
  needed: readonly AutomationPermission[],
  granted: readonly AutomationPermission[],
): AutomationPermission[] {
  return needed.filter((permission) => !granted.includes(permission));
}
