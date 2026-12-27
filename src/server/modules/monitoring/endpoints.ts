/**
 * Monitoring endpoints (design 04 section 19): the summary as JSON, and the same summary for the
 * server-rendered monitoring page, where a failed read becomes a result with a request ID (logged
 * like a failed request) instead of an error page.
 * Starting a smoke evaluation (ADR-094) answers JSON clients with the run ID, and the screen's plain
 * form (it ships no script) with a redirect back to the screen carrying the outcome.
 * Public: monitoringSummaryResponse, monitoringPageResult, type MonitoringPageResult,
 * startSmokeEvaluationResponse, quotaTodayResponse.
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
import { readQuotaToday } from "./quota-today";
import { queueSmokeEvaluation, readMonitoringSummary, refuseWhileEvaluationRuns } from "./service";

const START_LIMIT = { limit: 6, windowSeconds: 3600 };

function isFormPost(request: Request): boolean {
  const type = request.headers.get("content-type") ?? "";
  return type.startsWith("application/x-www-form-urlencoded");
}

function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { location } });
}

function backToScreen(notice: EvaluationNotice): Response {
  return seeOther(`/monitoring?evaluation=${notice}#evaluation`);
}

/** The page a failed form post lands on: never a raw JSON error (design 05 section 1). */
function formAnswerOf(error: unknown): Response {
  const code = error instanceof ApiError ? error.code : undefined;
  if (code === "unauthenticated") return seeOther("/sign-in");
  if (code === "evaluation_running") return backToScreen("running");
  if (code === "rate_limited") return backToScreen("limited");
  logStartFailure(error);
  return backToScreen("failed");
}

function logStartFailure(cause: unknown): void {
  log("error", "monitoring.evaluation_start_failed", {
    requestId: randomUUID(),
    causeName: cause instanceof Error ? cause.name : typeof cause,
  });
}

/** `ownerOf` resolves the session inside, so an expired one sends the form to sign-in. */
export async function startSmokeEvaluationResponse(input: {
  request: Request;
  ownerOf: (request: Request) => Promise<string>;
}): Promise<Response> {
  const { request, ownerOf } = input;
  // A cross-site post stays a plain refusal: nothing to be friendly about.
  assertSameOrigin(request, getConfig().appUrl);
  const isForm = isFormPost(request);
  try {
    const userId = await ownerOf(request);
    const now = new Date();
    // A start refused because one is running does not use up the hourly limit.
    await refuseWhileEvaluationRuns(getDb(), now);
    await enforceRateLimit(getDb(), { bucket: `evaluation:start:${userId}`, ...START_LIMIT });
    const runId = await queueSmokeEvaluation(getDb(), { userId, now });
    kickDispatcher();
    return isForm ? backToScreen("queued") : Response.json({ runId }, { status: 202 });
  } catch (error) {
    if (!isForm) throw error;
    return formAnswerOf(error);
  }
}

export type MonitoringPageResult =
  { kind: "loaded"; summary: MonitoringSummary } | { kind: "failed"; requestId: string };

export async function monitoringSummaryResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  const summary = await readMonitoringSummary(getDb(), { userId, now: new Date() });
  return Response.json(summary);
}

/** Today's quota alone, for the shell's ring (ADR-183): no owner stats or evaluation reads. */
export async function quotaTodayResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  return Response.json(await readQuotaToday(getDb(), { userId, now: new Date() }));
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
