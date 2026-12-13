/**
 * The automation editor's form (design 04 section 15): the fields the owner edits, the checks
 * before saving, and the request body they become. Pure, so the rules are unit tested.
 * Public: EditorForm, EMPTY_FORM, formFromDetail, checkForm, scheduleOfForm, conditionOfForm,
 * eventOfForm, ifConditionOf, IfRow, NEW_IF_ROW, permissionsNeeded,
 * activationError.
 */
import type { BriefingKind } from "@/contracts/briefings";
import {
  createAutomationBodySchema,
  wallTimeSchema,
  INACTIVE_DAYS_DEFAULT,
  type AutomationIfCondition,
  LEAD_MINUTES_DEFAULT,
  LEAD_MINUTES_MAX,
  LEAD_MINUTES_MIN,
  isArrivalEvent,
  type AutomationAction,
  type AutomationCondition,
  type AutomationEvent,
  type AutomationDetail,
  type AutomationTrigger,
  type ConditionTrigger,
  type EventTrigger,
  type CreateAutomationBody,
  type PriceWatchAction,
  type Schedule,
} from "@/contracts/automations";
import {
  type AutomationPermission,
  requiredPermissions,
  PERMISSION_LABELS,
} from "@/contracts/automation-permissions";

export type Frequency = Schedule["frequency"];

export type EditorForm = {
  name: string;
  frequency: Frequency;
  time: string;
  /** Used when the frequency is "weekly"; 0 is Sunday. */
  days: readonly number[];
  /** What each run does, when it is not a research monitor. */
  actionType: ActionChoice;
  taskTitle: string;
  /** Used when the action is "briefing" (ADR-074). */
  briefingKind: BriefingKind;
  /**
   * An action kept as it is: research monitors are made from the research dialog (ADR-069) and
   * price watches from a shopping comparison (ADR-078); the editor changes only name and schedule.
   */
  fixed?: FixedAction;
  /** A schedule, or a condition checked once a day (AUT-1, ADR-113). */
  triggerType: TriggerChoice;
  condition: AutomationCondition;
  /** Used when the condition is "project_inactive"; a string while the owner types. */
  inactiveDays: string;
  /** Which event: a task's due day ending (ADR-114) or a meeting starting (ADR-115). */
  event: AutomationEvent;
  /** Used for an event: minutes before the deadline or the meeting's start. */
  leadMinutes: string;
  /** The optional "If" section (AUT-2, ADR-118): every condition must hold when a run starts. */
  ifConditions: readonly IfRow[];
  /** Permissions the owner granted in "Then" (AUT-2, ADR-119); new automations start with none. */
  permissions: readonly AutomationPermission[];
};

/** One "If" condition while the owner edits it; days stay a string while they type. */
export type IfRow = { condition: AutomationCondition; days: string };

export const NEW_IF_ROW: IfRow = { condition: "task_overdue", days: String(INACTIVE_DAYS_DEFAULT) };

export type TriggerChoice = "schedule" | "event" | "condition";

export type ResearchAction = Extract<AutomationAction, { type: "research" }>;
export type FixedAction = ResearchAction | PriceWatchAction;

/** The actions the editor offers; research monitors are made from the research dialog. */
export type ActionChoice = "create_task" | "briefing";

export type FormErrors = Partial<
  Record<
    | "name"
    | "time"
    | "days"
    | "taskTitle"
    | "inactiveDays"
    | "leadMinutes"
    | "ifConditions"
    | "permissions",
    string
  >
>;

export const EMPTY_FORM: EditorForm = {
  name: "",
  frequency: "weekdays",
  time: "08:00",
  days: [1],
  actionType: "create_task",
  taskTitle: "",
  briefingKind: "daily",
  triggerType: "schedule",
  condition: "project_inactive",
  inactiveDays: String(INACTIVE_DAYS_DEFAULT),
  event: "task_deadline",
  leadMinutes: String(LEAD_MINUTES_DEFAULT),
  ifConditions: [],
  permissions: [],
};

const taskTitleOf = ({ title }: { title: string }) => title;

const briefingFields = ({ kind }: { kind: BriefingKind }) =>
  ({ actionType: "briefing", briefingKind: kind }) as const;

function triggerFields(trigger: AutomationTrigger): Partial<EditorForm> {
  if (trigger.type === "condition") {
    const { condition, days = INACTIVE_DAYS_DEFAULT } = trigger;
    return { triggerType: "condition", condition, inactiveDays: String(days) };
  }
  if (trigger.type === "event") {
    const { event, leadMinutes = LEAD_MINUTES_DEFAULT } = trigger;
    return { triggerType: "event", event, leadMinutes: String(leadMinutes) };
  }
  const { schedule } = trigger;
  const { frequency, time } = schedule;
  return { frequency, time, days: "days" in schedule ? schedule.days : EMPTY_FORM.days };
}

const ifRowOf = ({ condition, days = INACTIVE_DAYS_DEFAULT }: AutomationIfCondition): IfRow => ({
  condition,
  days: String(days),
});

export function formFromDetail(detail: AutomationDetail): EditorForm {
  const { name, trigger, action, conditions, permissions } = detail;
  const ifConditions = conditions.map(ifRowOf);
  const base = { ...EMPTY_FORM, name, ...triggerFields(trigger), ifConditions, permissions };
  if (action.type === "research" || action.type === "price_watch")
    return { ...base, fixed: action };
  if (action.type === "briefing") return { ...base, ...briefingFields(action) };
  return { ...base, taskTitle: taskTitleOf(action) };
}

/** The schedule the form describes, or undefined while the time or days are not valid. */
export function scheduleOfForm(form: EditorForm): Schedule | undefined {
  const { frequency, time, days } = form;
  if (!wallTimeSchema.safeParse(time).success) return undefined;
  if (frequency !== "weekly") return { frequency, time };
  return days.length === 0 ? undefined : { frequency, time, days: [...days] };
}

/** The whole number typed, or undefined unless it is within min and max. */
function wholeNumberIn(text: string, min: number, max: number): number | undefined {
  if (!/^\d{1,5}$/.test(text.trim())) return undefined;
  const value = Number(text.trim());
  return value >= min && value <= max ? value : undefined;
}

const inactiveDaysOf = ({ inactiveDays }: EditorForm) => wholeNumberIn(inactiveDays, 1, 90);

const leadMinutesOf = ({ leadMinutes }: EditorForm) =>
  wholeNumberIn(leadMinutes, LEAD_MINUTES_MIN, LEAD_MINUTES_MAX);

function triggerErrors(form: EditorForm): FormErrors {
  const { triggerType, time, frequency, days, condition } = form;
  if (triggerType === "condition") {
    const isDaysValid = condition !== "project_inactive" || inactiveDaysOf(form) !== undefined;
    return isDaysValid ? {} : { inactiveDays: "Choose 1 to 90 days." };
  }
  if (triggerType === "event") {
    if (isArrivalEvent(form.event)) return {};
    return leadMinutesOf(form) === undefined ? { leadMinutes: "Choose 5 to 1,440 minutes." } : {};
  }
  const errors: FormErrors = {};
  if (!wallTimeSchema.safeParse(time).success) errors.time = "Choose a time, such as 08:00.";
  if (frequency === "weekly" && days.length === 0) errors.days = "Choose at least one day.";
  return errors;
}

/** The condition an "If" row describes, or undefined while its days are not valid. */
export function ifConditionOf(row: IfRow): AutomationIfCondition | undefined {
  const { condition, days } = row;
  if (condition !== "project_inactive") return { condition };
  const valid = wholeNumberIn(days, 1, 90);
  return valid === undefined ? undefined : { condition, days: valid };
}

function errorsOf(form: EditorForm): FormErrors {
  const { name, taskTitle, fixed, actionType, ifConditions } = form;
  const errors: FormErrors = triggerErrors(form);
  if (ifConditions.some((row) => ifConditionOf(row) === undefined)) {
    errors.ifConditions = "Choose 1 to 90 days.";
  }
  if (name.trim() === "") errors.name = "Give the automation a name.";
  else if (name.trim().length > 120) errors.name = "Keep the name under 120 characters.";
  if (fixed !== undefined || actionType === "briefing") return errors;
  if (taskTitle.trim() === "") errors.taskTitle = "Say what the task should be called.";
  else if (taskTitle.trim().length > 200) errors.taskTitle = "Keep the title under 200 characters.";
  return errors;
}

function actionOf(form: EditorForm): AutomationAction {
  const { fixed, actionType, briefingKind, taskTitle } = form;
  if (fixed !== undefined) return fixed;
  return actionType === "briefing"
    ? { type: "briefing", kind: briefingKind }
    : { type: "create_task", title: taskTitle };
}

/** The condition trigger the form describes, or undefined while its days are not valid. */
export function conditionOfForm(form: EditorForm): ConditionTrigger | undefined {
  const { condition } = form;
  if (condition !== "project_inactive") return { type: "condition", condition };
  const days = inactiveDaysOf(form);
  return days === undefined ? undefined : { type: "condition", condition, days };
}

/** The event trigger the form describes, or undefined while its lead time is not valid. */
export function eventOfForm(form: EditorForm): EventTrigger | undefined {
  const { event } = form;
  if (isArrivalEvent(event)) return { type: "event", event };
  const leadMinutes = leadMinutesOf(form);
  return leadMinutes === undefined ? undefined : { type: "event", event, leadMinutes };
}

function triggerOfForm(form: EditorForm): AutomationTrigger | undefined {
  if (form.triggerType === "condition") return conditionOfForm(form);
  if (form.triggerType === "event") return eventOfForm(form);
  const schedule = scheduleOfForm(form);
  return schedule === undefined ? undefined : { type: "schedule", schedule };
}

/**
 * The permissions the form's trigger and action need, for the switch list in "Then". Only the event
 * and the action decide them, so the list stays right while other fields are still invalid.
 */
export function permissionsNeeded(form: EditorForm): AutomationPermission[] {
  const { triggerType, event } = form;
  const trigger: AutomationTrigger =
    triggerType === "event"
      ? { type: "event", event }
      : { type: "condition", condition: "task_overdue" };
  return requiredPermissions({ trigger, action: actionOf(form) });
}

/** Why the form cannot be activated as it stands: a needed permission is off (ADR-119). */
export function activationError(form: EditorForm): string | undefined {
  const missing = permissionsNeeded(form).filter((item) => !form.permissions.includes(item));
  if (missing.length === 0) return undefined;
  return `Turn on ${missing.map((item) => PERMISSION_LABELS[item]).join(", ")} to activate it.`;
}

export type FormCheck =
  { kind: "valid"; body: CreateAutomationBody } | { kind: "invalid"; errors: FormErrors };

/** Checks the form; when it is valid, answers with the body to send. */
export function checkForm(form: EditorForm): FormCheck {
  const errors = errorsOf(form);
  const trigger = triggerOfForm(form);
  if (Object.keys(errors).length > 0 || trigger === undefined) return { kind: "invalid", errors };
  const { name, ifConditions } = form;
  const action = actionOf(form);
  const granted = new Set(form.permissions);
  const parsed = createAutomationBodySchema.safeParse({
    name,
    trigger,
    action,
    conditions: ifConditions.map(ifConditionOf),
    // Only what this trigger and action need is kept; a switch hidden by a change is dropped.
    permissions: requiredPermissions({ trigger, action }).filter((item) => granted.has(item)),
  });
  const { success, data } = parsed;
  return success
    ? { kind: "valid", body: data }
    : { kind: "invalid", errors: { name: "Check the fields and try again." } };
}
