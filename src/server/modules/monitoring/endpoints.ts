/**
 * Monitoring endpoint (design 04 section 19). Public: monitoringSummaryResponse.
 */
import { getDb } from "@/server/platform/db/client";
import { readMonitoringSummary } from "./service";

export async function monitoringSummaryResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  const summary = await readMonitoringSummary(getDb(), { userId, now: new Date() });
  return Response.json(summary);
}
