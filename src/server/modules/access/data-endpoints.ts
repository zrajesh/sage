/**
 * Data endpoints for Settings (ACC-5, ACC-6; ADR-097). Each needs the same origin, a sign-in no
 * older than RECENT_SIGN_IN_MS (assertRecentSignIn), and a per-owner rate limit.
 * Public: exportDataResponse, deleteCategoryResponse, deleteAccountResponse.
 */
import { DATA_CATEGORY_VALUES, deleteAccountBodySchema, type DataCategory } from "@/contracts/data";
import { errors } from "@/server/platform/http/api-error";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { log } from "@/server/platform/http/logger";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { createProviders } from "@/server/platform/providers";
import { buildDataExport } from "./data-export";
import { assertRecentSignIn, type ResolvedSession } from "./service";
import { clearSessionCookie, requireSession } from "./web";
import { deleteAccount, deleteCategory } from "./data-delete";
import { readJsonBody } from "@/server/platform/http/limited-form";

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

function isCategory(value: string): value is DataCategory {
  return DATA_CATEGORY_VALUES.some((category) => category === value);
}

export async function deleteCategoryResponse(input: {
  request: Request;
  category: string;
}): Promise<Response> {
  const { request, category } = input;
  const now = new Date();
  const { userId } = await recentSession(request, now);
  if (!isCategory(category)) throw errors.notFound();
  await enforceRateLimit(getDb(), {
    bucket: `data:delete:${userId}`,
    limit: 20,
    windowSeconds: 600,
  });
  const { files } = createProviders(getConfig());
  const deleted = await deleteCategory({ db: getDb(), files }, { userId, category });
  log("info", "data.category_deleted", { category, deleted });
  return Response.json({ deleted });
}

/** Account deletion attempts an owner may make in ten minutes (security section 7, ADR-139). */
export const ACCOUNT_DELETION_LIMIT = 5;

export async function deleteAccountResponse(request: Request): Promise<Response> {
  const now = new Date();
  const { userId } = await recentSession(request, now);
  await enforceRateLimit(getDb(), {
    bucket: `data:delete-account:${userId}`,
    limit: ACCOUNT_DELETION_LIMIT,
    windowSeconds: 600,
  });
  const body: unknown = await readJsonBody(request);
  if (!deleteAccountBodySchema.safeParse(body).success) {
    throw errors.invalidInput('Type "delete my account" to confirm.', { fields: ["confirm"] });
  }
  const config = getConfig();
  const { files } = createProviders(config);
  await deleteAccount({ db: getDb(), files }, userId);
  log("info", "account.deleted", {});
  const response = new Response(null, { status: 204 });
  response.headers.append("set-cookie", clearSessionCookie(config));
  return response;
}
