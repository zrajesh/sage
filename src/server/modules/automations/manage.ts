/**
 * Automation management (AUT-2, AUT-3, AUT-4, AUT-6; design 04 section 15; ADR-044).
 * Responsibility: create, edit, activate, pause and delete automations, show their runs, and test
 * one. Activating or editing an active automation plans its runs at once (architecture 07 section 2);
 * runs already planned check the schedule again when they wake. A test run shows what the action
 * would do and changes nothing.
 * Public: createAutomation, listAutomations, getAutomation, followsMeetingsById, followsMailById,
 * updateAutomation, setAutomationStatus, deleteAutomation, listAutomationRuns, testRunAutomation,
 * startManualRun, runStatus, validAutomationId. A manual run acts for real at once, whatever the status (ADR-046).
 */
import * as z from "zod/mini";
import {
  describeTrigger,
  automationActionSchema,
  automationConditionsSchema,
  automationTriggerSchema,
  isArrivalTrigger,
  describeAction,
  AUTOMATION_RUN_STATUS_VALUES,
  AUTOMATION_STATUS_VALUES,
  type AutomationAction,
  type AutomationDetail,
  type AutomationRunItem,
  type AutomationRunStatus,
  type AutomationStatus,
  type AutomationSummary,
  type AutomationTrigger,
  type CreateAutomationBody,
  type UpdateAutomationBody,
} from "@/contracts/automations";
import {
  automationPermissionsSchema,
  missingPermissions,
  requiredPermissions,
  PERMISSION_LABELS,
} from "@/contracts/automation-permissions";
import { estimateResearch } from "@/contracts/research-estimate";
import { ownerTimeZone } from "@/server/modules/access/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";
import { isTimeZone, nextOccurrences, occurrencesBetween } from "@/server/platform/time/schedule";
import { planOwner, queueManualRun } from "./service";
import { deadlineRunsPerMonth } from "./deadlines";
import { arrivalRunsPerMonth } from "./arrivals";
import {
  isMeetingTrigger,
  meetingInstants,
  meetingRunsPerMonth,
  type MeetingStarts,
} from "./meetings";
import { isMailTrigger, mailRunsPerMonth, type MailArrivals } from "./mail-arrivals";

const LIST_LIMIT = 200;
const RUN_HISTORY_LIMIT = 100;
const DAY_MS = 86_400_000;
const MONTH_DAYS = 30;
const EVENTS_PER_RUN = 3;

/** A malformed id can never name an automation, so it is a 404 like a foreign one. */
export function validAutomationId(id: string): string {
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  return id;
}

const statusOf = (value: string): AutomationStatus =>
  AUTOMATION_STATUS_VALUES.find((status) => status === value) ?? "draft";

const runStatusOf = (value: string): AutomationRunStatus =>
  AUTOMATION_RUN_STATUS_VALUES.find((status) => status === value) ?? "failed";

async function zoneOf(tx: Tx): Promise<string> {
  const timeZone = await ownerTimeZone(tx);
  return isTimeZone(timeZone) ? timeZone : "UTC";
}

function parsed(row: repository.DefinitionRow) {
  const { trigger, action, conditions, permissions } = row;
  return {
    trigger: automationTriggerSchema.parse(trigger),
    action: automationActionSchema.parse(action),
    conditions: automationConditionsSchema.parse(conditions),
    // A stored list that breaks the contract grants nothing; it never breaks the read (B1).
    permissions: z.catch(automationPermissionsSchema, []).parse(permissions),
  };
}

/**
 * Refuses an automation that would be active while a permission its trigger or action needs is off
 * (AUT-2, ADR-119), naming each one, so it never runs unseen with less than it needs.
 */
function assertPermitted(row: repository.DefinitionRow): void {
  const { trigger, action, permissions } = parsed(row);
  const missing = missingPermissions(requiredPermissions({ trigger, action }), permissions);
  if (missing.length === 0) return;
  const names = missing.map((permission) => PERMISSION_LABELS[permission]).join(", ");
  throw errors.conflict(
    "permission_required",
    `Turn on the permissions this automation needs first: ${names}.`,
  );
}

/** Model tokens one run is expected to use (AUT-6): a research monitor's run is a whole research. */
function tokensPerRun(action: AutomationAction): number {
  if (action.type !== "research") return 0;
  const { depth } = action;
  return estimateResearch(depth).tokens;
}

function summaryOf(row: repository.DefinitionRow): AutomationSummary {
  const { id, name, status, paused_reason, next_run_at, last_run_status, last_run_at } = row;
  const { trigger, action } = parsed(row);
  return {
    id,
    name,
    status: statusOf(status),
    pausedReason: paused_reason,
    schedulePreview: describeTrigger(trigger),
    actionPreview: describeAction(action),
    nextRunAt: next_run_at?.toISOString() ?? null,
    lastRun:
      last_run_status === null || last_run_at === null
        ? null
        : { status: runStatusOf(last_run_status), at: last_run_at.toISOString() },
  };
}

export async function listAutomations(tx: Tx): Promise<AutomationSummary[]> {
  const rows = await repository.listDefinitions(tx, LIST_LIMIT);
  return rows.map(summaryOf);
}

/**
 * The next three run times and the runs expected in 30 days. A condition is checked once a day and
 * may run each time, so its estimate is the upper bound of one run a day (ADR-113); its run times
 * are not known in advance. A deadline event runs once per due day of open tasks in the next 30 days
 * (ADR-114). A meeting event runs once per meeting start in `meetings` (the next 30 days, read by the
 * caller), or at most one an hour when Calendar could not be read (ADR-115). A GitHub event runs at
 * most once per hour that had a GitHub event in the last 30 days (ADR-116). An important mail event
 * runs at most once per hour that had important mail, from `mail` read by the caller (ADR-117).
 */
async function runOutlook(
  tx: Tx,
  input: { trigger: AutomationTrigger; now: Date; meetings: MeetingStarts; mail: MailArrivals },
): Promise<{ nextRuns: Date[]; runsPerMonth: number }> {
  const { trigger, now, meetings, mail } = input;
  if (trigger.type === "condition") return { nextRuns: [], runsPerMonth: MONTH_DAYS };
  if (isMailTrigger(trigger)) return { nextRuns: [], runsPerMonth: mailRunsPerMonth(mail) };
  if (isArrivalTrigger(trigger)) {
    return { nextRuns: [], runsPerMonth: await arrivalRunsPerMonth(tx, now) };
  }
  if (isMeetingTrigger(trigger)) {
    const to = new Date(now.getTime() + MONTH_DAYS * DAY_MS);
    const upcoming = meetingInstants({ trigger, starts: meetings, from: now, to });
    return { nextRuns: upcoming.slice(0, 3), runsPerMonth: meetingRunsPerMonth(meetings) };
  }
  const timeZone = await zoneOf(tx);
  if (trigger.type === "event") {
    return { nextRuns: [], runsPerMonth: await deadlineRunsPerMonth(tx, { timeZone, now }) };
  }
  const { schedule } = trigger;
  const month = occurrencesBetween(schedule, {
    timeZone,
    from: now,
    to: new Date(now.getTime() + MONTH_DAYS * DAY_MS),
  });
  return {
    nextRuns: nextOccurrences(schedule, { timeZone, after: now, count: 3 }),
    runsPerMonth: month.length,
  };
}

/**
 * One automation with its next runs and estimate. A meeting trigger's outlook needs the next 30 days
 * of meetings, and an important mail trigger's the arrivals of important mail, read by the caller
 * before the transaction (followsMeetingsById and followsMailById tell it whether).
 */
export async function getAutomation(
  tx: Tx,
  input: { id: string; now: Date; meetings?: MeetingStarts; mail?: MailArrivals },
): Promise<AutomationDetail> {
  const { id, now, meetings = "unavailable", mail = "unavailable" } = input;
  const row = await repository.findDefinition(tx, id);
  if (row === undefined) {
    throw errors.notFound();
  }
  const { trigger, action, conditions, permissions } = parsed(row);
  const { consecutive_failures, created_at, updated_at } = row;
  const { nextRuns, runsPerMonth } = await runOutlook(tx, { trigger, now, meetings, mail });
  return {
    ...summaryOf(row),
    trigger,
    action,
    conditions,
    requiredPermissions: requiredPermissions({ trigger, action }),
    permissions,
    nextRuns: nextRuns.map((at) => at.toISOString()),
    consecutiveFailures: consecutive_failures,
    estimate: {
      runsPerMonth,
      workflowEventsPerMonth: runsPerMonth * EVENTS_PER_RUN,
      modelTokensPerRun: tokensPerRun(action),
    },
    createdAt: created_at.toISOString(),
    updatedAt: updated_at.toISOString(),
  };
}

/** New automations start as drafts; nothing runs until the owner activates one. */
export async function createAutomation(
  tx: Tx,
  input: { userId: string; body: CreateAutomationBody },
): Promise<string> {
  const { userId, body } = input;
  return await repository.insertDefinition(tx, { userId, ...body });
}

/** Whether the stored automation follows meetings; false when it is missing or follows anything else. */
export async function followsMeetingsById(tx: Tx, id: string): Promise<boolean> {
  const row = await repository.findDefinition(tx, id);
  if (row === undefined) return false;
  const { success, data } = automationTriggerSchema.safeParse(row.trigger);
  return success && isMeetingTrigger(data);
}

/** Whether the stored automation follows important mail; false when it is missing or follows anything else. */
export async function followsMailById(tx: Tx, id: string): Promise<boolean> {
  const row = await repository.findDefinition(tx, id);
  if (row === undefined) return false;
  const { success, data } = automationTriggerSchema.safeParse(row.trigger);
  return success && isMailTrigger(data);
}

export async function updateAutomation(
  tx: Tx,
  input: { userId: string; id: string; body: UpdateAutomationBody; meetings?: MeetingStarts },
): Promise<void> {
  const { userId, id, body, meetings } = input;
  const { name = null, trigger = null, action = null, conditions = null } = body;
  const { permissions = null } = body;
  const status = await repository.updateDefinition(tx, id, {
    ...{ name, trigger, action, conditions, permissions },
  });
  if (status === null) {
    throw errors.notFound();
  }
  // An active automation stays fully permitted: an edit that would leave it short is undone.
  const row = status === "active" ? await repository.findDefinition(tx, id) : undefined;
  if (row !== undefined) assertPermitted(row);
  if (trigger !== null) {
    // Runs planned for the old schedule would otherwise show as the next run until skipped.
    await repository.dropPlannedRuns(tx, id);
  }
  if (status === "active") {
    await planOwner(tx, {
      userId,
      from: new Date(),
      ...(meetings === undefined ? {} : { meetings }),
    });
  }
}

export async function setAutomationStatus(
  tx: Tx,
  input: { userId: string; id: string; status: "active" | "paused"; meetings?: MeetingStarts },
): Promise<void> {
  const { userId, id, status, meetings } = input;
  if (status === "active") {
    const row = await repository.findDefinition(tx, id);
    if (row === undefined) throw errors.notFound();
    assertPermitted(row);
  }
  if (!(await repository.setDefinitionStatus(tx, id, status))) {
    throw errors.notFound();
  }
  if (status === "active") {
    await planOwner(tx, {
      userId,
      from: new Date(),
      ...(meetings === undefined ? {} : { meetings }),
    });
  }
}

export async function deleteAutomation(tx: Tx, id: string): Promise<void> {
  if (!(await repository.deleteDefinition(tx, id))) {
    throw errors.notFound();
  }
}

export async function listAutomationRuns(tx: Tx, id: string): Promise<AutomationRunItem[]> {
  if ((await repository.findDefinition(tx, id)) === undefined) {
    throw errors.notFound();
  }
  const rows = await repository.listRuns(tx, id, RUN_HISTORY_LIMIT);
  return rows.map(
    ({ id: runId, reason, status, outcome_code, scheduled_for, finished_at, result_id }) => ({
      id: runId,
      reason,
      status: runStatusOf(status),
      outcomeCode: outcome_code,
      scheduledFor: scheduled_for.toISOString(),
      finishedAt: finished_at?.toISOString() ?? null,
      resultId: result_id,
    }),
  );
}

/** A dry run (AUT-3): records the test and says what the action would do, changing nothing else. */
export async function testRunAutomation(
  tx: Tx,
  input: { userId: string; id: string },
): Promise<{ runId: string; preview: string }> {
  const { userId, id } = input;
  const row = await repository.findDefinition(tx, id);
  if (row === undefined) {
    throw errors.notFound();
  }
  const { action } = parsed(row);
  const runId = await repository.insertTestRun(tx, { userId, automationId: id });
  return { runId, preview: describeAction(action) };
}

/** Run now and Retry: queues a real run of the action; the caller runs it at once. */
export async function startManualRun(
  tx: Tx,
  input: { userId: string; id: string },
): Promise<string> {
  const { userId, id } = input;
  if ((await repository.findDefinition(tx, id)) === undefined) {
    throw errors.notFound();
  }
  return await queueManualRun(tx, { userId, automationId: id });
}

export async function runStatus(tx: Tx, runId: string): Promise<AutomationRunStatus> {
  return runStatusOf((await repository.findRunStatus(tx, runId)) ?? "scheduled");
}
