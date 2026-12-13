/**
 * Automation management (AUT-2, AUT-3, AUT-4, AUT-6; design 04 section 15; ADR-044).
 * Responsibility: create, edit, activate, pause and delete automations, show their runs, and test
 * one. Activating or editing an active automation plans its runs at once (architecture 07 section 2);
 * runs already planned check the schedule again when they wake. A test run shows what the action
 * would do and changes nothing.
 * Public: createAutomation, listAutomations, getAutomation, updateAutomation, setAutomationStatus,
 * deleteAutomation, listAutomationRuns, testRunAutomation, startManualRun, runStatus,
 * validAutomationId. A manual run acts for real at once, whatever the status (ADR-046).
 */
import { z } from "zod";
import {
  describeTrigger,
  automationActionSchema,
  automationTriggerSchema,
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
import { estimateResearch } from "@/contracts/research-estimate";
import { ownerTimeZone } from "@/server/modules/access/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";
import { isTimeZone, nextOccurrences, occurrencesBetween } from "@/server/platform/time/schedule";
import { planOwner, queueManualRun } from "./service";
import { deadlineRunsPerMonth } from "./deadlines";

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
  const { trigger, action } = row;
  return {
    trigger: automationTriggerSchema.parse(trigger),
    action: automationActionSchema.parse(action),
  };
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
 * (ADR-114).
 */
async function runOutlook(
  tx: Tx,
  input: { trigger: AutomationTrigger; now: Date },
): Promise<{ nextRuns: Date[]; runsPerMonth: number }> {
  const { trigger, now } = input;
  if (trigger.type === "condition") return { nextRuns: [], runsPerMonth: MONTH_DAYS };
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

export async function getAutomation(
  tx: Tx,
  input: { id: string; now: Date },
): Promise<AutomationDetail> {
  const { id, now } = input;
  const row = await repository.findDefinition(tx, id);
  if (row === undefined) {
    throw errors.notFound();
  }
  const { trigger, action } = parsed(row);
  const { consecutive_failures, created_at, updated_at } = row;
  const { nextRuns, runsPerMonth } = await runOutlook(tx, { trigger, now });
  return {
    ...summaryOf(row),
    trigger,
    action,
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

export async function updateAutomation(
  tx: Tx,
  input: { userId: string; id: string; body: UpdateAutomationBody },
): Promise<void> {
  const { userId, id, body } = input;
  const { name = null, trigger = null, action = null } = body;
  const status = await repository.updateDefinition(tx, id, { name, trigger, action });
  if (status === null) {
    throw errors.notFound();
  }
  if (trigger !== null) {
    // Runs planned for the old schedule would otherwise show as the next run until skipped.
    await repository.dropPlannedRuns(tx, id);
  }
  if (status === "active") {
    await planOwner(tx, { userId, from: new Date() });
  }
}

export async function setAutomationStatus(
  tx: Tx,
  input: { userId: string; id: string; status: "active" | "paused" },
): Promise<void> {
  const { userId, id, status } = input;
  if (!(await repository.setDefinitionStatus(tx, id, status))) {
    throw errors.notFound();
  }
  if (status === "active") {
    await planOwner(tx, { userId, from: new Date() });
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
