/**
 * Monitoring endpoints (design 04 section 19): the summary as JSON, and the same summary for the
 * server-rendered monitoring page, where a failed read becomes a result with a request ID (logged
 * like a failed request) instead of an error page.
 * Public: monitoringSummaryResponse, monitoringPageResult, type MonitoringPageResult.
 */
import { randomUUID } from "node:crypto";
import type { MonitoringSummary } from "@/contracts/monitoring";
import { getDb } from "@/server/platform/db/client";
import { log } from "@/server/platform/http/logger";
import { readMonitoringSummary } from "./service";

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
