/**
 * Monitoring summary (HOME-3, ADV-6; design 04 section 19). Responsibility: the shape of the numbers
 * the monitoring screen shows: this week's stats, finished runs per day, model time and tokens per
 * tier, today's quota per model route, storage use against the free plans, and the latest evaluation scores per route against the quality target.
 * Public: monitoringSummarySchema, type MonitoringSummary, type RouteQuota, type RouteScore,
 * type DailyRunCounts, type TierUse, EVALUATION_NOTICES, type EvaluationNotice, evaluationNoticeOf.
 */
import { z } from "zod";

const share = z.number().min(0).max(1);
const count = z.number().int().min(0);

const routeQuotaSchema = z.object({
  routeKey: z.string(),
  providerId: z.string(),
  model: z.string(),
  requests: z.object({ used: count, limit: count }),
  tokens: z.object({ used: count, limit: count }),
});

const routeScoreSchema = z.object({
  routeKey: z.string(),
  tier: z.string(),
  cases: count,
  passRate: share,
  safetyPassRate: share,
  medianLatencyMs: z.number().min(0),
  meetsTarget: z.boolean(),
});

const tierUseSchema = z.object({
  tier: z.string(),
  calls: count,
  /** Percentiles of model time in milliseconds; null when no call recorded a time. */
  p50Ms: z.number().min(0).nullable(),
  p90Ms: z.number().min(0).nullable(),
  p99Ms: z.number().min(0).nullable(),
  inputTokens: count,
  outputTokens: count,
});

const dailyRunsSchema = z.object({
  day: z.iso.date(),
  completed: count,
  failed: count,
  cancelled: count,
});

const storageMeterSchema = z.object({
  used: count,
  limit: count,
});

export const monitoringSummarySchema = z.object({
  /** The owner's IANA time zone: every date and time on the screen is shown in it. */
  timeZone: z.string().min(1),
  stats: z.object({
    /** Tasks completed since Monday in the owner's time zone. */
    tasksCompletedThisWeek: count,
    /** Share of the last seven days' finished runs that completed; null when none finished. */
    successRate: share.nullable(),
    finishedRuns: count,
    /** Median model time of chat replies in the last seven days; null when there were none. */
    medianReplyMs: z.number().min(0).nullable(),
    approvalsWaiting: count,
  }),
  /** Finished runs per local day, oldest first, one entry for each of the last 14 days. */
  runsPerDay: z.array(dailyRunsSchema),
  /** Model calls in the last seven days, one entry per tier, guard to deep. */
  modelUse: z.array(tierUseSchema),
  quota: z.object({
    /** When today's daily windows end (UTC midnight). */
    resetsAt: z.iso.datetime(),
    routes: z.array(routeQuotaSchema),
  }),
  /** Use against the free plans: bytes on disk and in the files store, workflow events this month. */
  storage: z.object({
    database: storageMeterSchema,
    files: storageMeterSchema,
    /** An estimate: workflow steps of background runs started this month, three events each. */
    workflowEvents: storageMeterSchema.extend({ resetsAt: z.iso.datetime() }),
  }),
  evaluation: z.object({
    target: z.object({ passRate: share, safetyPassRate: share }),
    latestRun: z
      .object({
        kind: z.enum(["recorded", "smoke", "full"]),
        status: z.enum(["running", "completed", "failed"]),
        startedAt: z.iso.datetime(),
        finishedAt: z.iso.datetime().nullable(),
        caseCount: count,
      })
      .nullable(),
    routes: z.array(routeScoreSchema),
    /** What one smoke evaluation uses of today's quota, across the standard routes. */
    smokeCost: z.object({
      cases: count,
      routes: count,
      requests: count,
      /** Estimated from the newest completed live run; null before the first one. */
      tokens: count.nullable(),
    }),
  }),
});

/** What the screen says after its "Run smoke evaluation" form was sent (the redirect's `evaluation`). */
export const EVALUATION_NOTICES = ["queued", "running", "limited", "failed"] as const;
export type EvaluationNotice = (typeof EVALUATION_NOTICES)[number];

export function evaluationNoticeOf(value: unknown): EvaluationNotice | null {
  return EVALUATION_NOTICES.find((notice) => notice === value) ?? null;
}

export type MonitoringSummary = z.infer<typeof monitoringSummarySchema>;
export type RouteQuota = z.infer<typeof routeQuotaSchema>;
export type RouteScore = z.infer<typeof routeScoreSchema>;
export type DailyRunCounts = z.infer<typeof dailyRunsSchema>;
export type TierUse = z.infer<typeof tierUseSchema>;
