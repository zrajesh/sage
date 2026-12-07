/**
 * Monitoring endpoints (design 04 section 19): the summary as JSON, and the same summary for the
 * server-rendered monitoring page, where a failed read becomes a result with a request ID (logged
 * like a failed request) instead of an error page.
 * Starting a smoke evaluation (ADR-094) answers JSON clients with the run ID, and the screen's plain
 * form (it ships no script) with a redirect back to the screen carrying the outcome.
 * Public: monitoringSummaryResponse, monitoringPageResult, type MonitoringPageResult,
 * startSmokeEvaluationResponse.
 */
import { randomUUID } from "node:crypto";
import type { EvaluationNotice, MonitoringSummary } from "@/contracts/monitoring";
import { getDb } from "@/server/platform/db/client";
import { getConfig } from "@/server/platform/config/config";
import { ApiError } from "@/server/platform/http/api-error";
import { log } from "@/server/platform/http/logger";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { kickDispatcher } from "@/workflows/dispatcher";
import { queueSmokeEvaluation, readMonitoringSummary } from "./service";

const START_LIMIT = { limit: 6, windowSeconds: 3600 };

function isFormPost(request: Request): boolean {
  const type = request.headers.get("content-type") ?? "";
  return type.startsWith("application/x-www-form-urlencoded");
}

function backToScreen(notice: EvaluationNotice): Response {
  return new Response(null, {
    status: 303,
    headers: { location: `/monitoring?evaluation=${notice}#evaluation` },
  });
}

/** The notice a refusal becomes for the form; other failures stay errors. */
function noticeOf(error: unknown): EvaluationNotice | undefined {
  if (!(error instanceof ApiError)) return undefined;
  if (error.code === "evaluation_running") return "running";
  if (error.code === "rate_limited") return "limited";
  return undefined;
}

export async function startSmokeEvaluationResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  const isForm = isFormPost(request);
  try {
    await enforceRateLimit(getDb(), { bucket: `evaluation:start:${userId}`, ...START_LIMIT });
    const runId = await queueSmokeEvaluation(getDb(), { userId, now: new Date() });
    kickDispatcher();
    return isForm ? backToScreen("queued") : Response.json({ runId }, { status: 202 });
  } catch (error) {
    const notice = isForm ? noticeOf(error) : undefined;
    if (notice === undefined) throw error;
    return backToScreen(notice);
  }
}

export type MonitoringPageResult =
  { kind: "loaded"; summary: MonitoringSummary } | { kind: "failed"; requestId: string };

export async function monitoringSummaryResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  const summary = await readMonitoringSummary(getDb(), { userId, now: new Date() });
  return Response.json(summary);
}

export async function monitoringPageResult(userId: string): Promise<MonitoringPageResult> {
  try {
    const summary = await readMonitoringSummary(getDb(), { userId, now: new Date() });
    return { kind: "loaded", summary };
  } catch (error) {
    const requestId = randomUUID();
    log("error", "monitoring.load_failed", {
      requestId,
      causeName: error instanceof Error ? error.name : typeof error,
    });
    return { kind: "failed", requestId };
  }
}
