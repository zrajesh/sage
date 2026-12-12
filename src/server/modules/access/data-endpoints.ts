/**
 * Data endpoints for Settings (ACC-5, ACC-6; ADR-097). Each needs the same origin, a sign-in no
 * older than RECENT_SIGN_IN_MS (assertRecentSignIn), and a per-owner rate limit. Public: exportDataResponse.
 */
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { log } from "@/server/platform/http/logger";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { createProviders } from "@/server/platform/providers";
import { buildDataExport } from "./data-export";
import { assertRecentSignIn, type ResolvedSession } from "./service";
import { requireSession } from "./web";

async function recentSession(request: Request, now: Date): Promise<ResolvedSession> {
  const config = getConfig();
  assertSameOrigin(request, config.appUrl);
  const session = await requireSession({ sql: getDb(), config, request, now });
  assertRecentSignIn(session, now);
  return session;
}

export async function exportDataResponse(request: Request): Promise<Response> {
  const now = new Date();
  const { userId } = await recentSession(request, now);
  await enforceRateLimit(getDb(), {
    bucket: `data:export:${userId}`,
    limit: 5,
    windowSeconds: 600,
  });
  const { files } = createProviders(getConfig());
  const { archive, fileName } = await buildDataExport({ db: getDb(), files, userId, now });
  log("info", "data.exported", { bytes: archive.length });
  return new Response(new Blob([archive], { type: "application/zip" }), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${fileName}"`,
      "cache-control": "no-store",
    },
  });
}
