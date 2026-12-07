/**
 * Monitoring service (HOME-3, ADV-6; design 04 section 19). Responsibility: gather the monitoring
 * summary: the owner's week (tasks completed, run success, reply time, approvals waiting, model time
 * and tokens per tier) inside the owner's row security, and the system data every owner shares
 * (today's quota per route, the latest live evaluation). Public: readMonitoringSummary.
 */
import type { MonitoringSummary } from "@/contracts/monitoring";
import { ownerToday, ownerTimeZone } from "@/server/modules/access/service";
import { listPendingApprovals } from "@/server/modules/approvals/service";
import { countCompletedTasks } from "@/server/modules/tasks/service";
import {
  medianReplyMs,
  modelUseByTier,
  runOutcomes,
  runsPerDay,
} from "@/server/modules/usage/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { readLatestEvalRun, type EvalRunView } from "@/server/platform/llm/eval-store";
import { windowEndOf, windowStartOf } from "@/server/platform/llm/quota-ledger";
import { readDailyUse, readLatestMeasurements } from "@/server/platform/llm/route-measurements";
import { QUALITY_TARGET } from "@/server/platform/llm/route-ranking";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";
import { TIERS } from "@/server/platform/llm/types";
import {
  fillDays,
  fillTiers,
  lastDays,
  routeQuotas,
  routeScores,
  successRateOf,
  weekStartOf,
} from "./summary";

const DAY_MS = 86_400_000;
const STATS_PERIOD_MS = 7 * DAY_MS;
const CHART_DAYS = 14;

async function ownerStats(
  db: Db,
  input: { userId: string; now: Date },
): Promise<Pick<MonitoringSummary, "stats" | "runsPerDay" | "modelUse">> {
  const { userId, now } = input;
  const since = new Date(now.getTime() - STATS_PERIOD_MS);
  return await withOwner(db, userId, async (tx) => {
    const [today, timeZone] = [await ownerToday(tx), await ownerTimeZone(tx)];
    const tasksCompletedThisWeek = await countCompletedTasks(tx, {
      from: weekStartOf(today),
      timeZone,
    });
    const outcomes = await runOutcomes(tx, since);
    const replyMs = await medianReplyMs(tx, since);
    const approvalsWaiting = (await listPendingApprovals(tx, now)).length;
    const days = lastDays(today, CHART_DAYS);
    // A day ago more than the window covers every zone's first local day.
    const chartSince = new Date(now.getTime() - (CHART_DAYS + 1) * DAY_MS);
    const daily = await runsPerDay(tx, { since: chartSince, timeZone });
    const tiers = await modelUseByTier(tx, since);
    return {
      stats: {
        tasksCompletedThisWeek,
        ...successRateOf(outcomes),
        medianReplyMs: replyMs,
        approvalsWaiting,
      },
      runsPerDay: fillDays(days, daily),
      modelUse: fillTiers(TIERS, tiers),
    };
  });
}

function runView(run: EvalRunView): NonNullable<MonitoringSummary["evaluation"]["latestRun"]> {
  const { kind, status, startedAt, finishedAt, caseCount } = run;
  return {
    kind,
    status,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt?.toISOString() ?? null,
    caseCount,
  };
}

async function evaluationSection(db: Db): Promise<MonitoringSummary["evaluation"]> {
  const [latest, measurements] = await Promise.all([
    readLatestEvalRun(db),
    readLatestMeasurements(db),
  ]);
  return {
    target: { passRate: QUALITY_TARGET, safetyPassRate: 1 },
    latestRun: latest === null ? null : runView(latest),
    routes: routeScores(measurements),
  };
}

export async function readMonitoringSummary(
  db: Db,
  input: { userId: string; now: Date },
): Promise<MonitoringSummary> {
  const { now } = input;
  const [owned, used, evaluation] = await Promise.all([
    ownerStats(db, input),
    readDailyUse(db, now),
    evaluationSection(db),
  ]);
  return {
    ...owned,
    quota: {
      resetsAt: windowEndOf(windowStartOf(now)).toISOString(),
      routes: routeQuotas(DEFAULT_ROUTES, used),
    },
    evaluation,
  };
}
