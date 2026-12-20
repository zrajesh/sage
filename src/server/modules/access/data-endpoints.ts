/**
 * Data endpoints for Settings (ACC-5, ACC-6; ADR-097). Each needs the same origin, a sign-in no
 * older than RECENT_SIGN_IN_MS (assertRecentSignIn), and a per-owner rate limit.
 * Public: exportDataResponse, downloadBackupResponse, deleteCategoryResponse, deleteAccountResponse.
 */
import { DATA_CATEGORY_VALUES, deleteAccountBodySchema, type DataCategory } from "@/contracts/data";
import { errors } from "@/server/platform/http/api-error";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { listOwnerIds } from "@/server/platform/db/owners";
import { withOwner } from "@/server/platform/db/with-owner";
import { recordBackupDownload } from "@/server/platform/backup/downloads";
import { log } from "@/server/platform/http/logger";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { createProviders } from "@/server/platform/providers";
import { buildDataExport } from "./data-export";
import { assertRecentSignIn, type ResolvedSession } from "./service";
import { clearSessionCookie, requireSession } from "./web";
import { deleteAccount, deleteCategory } from "./data-delete";
import { readJsonBody } from "@/server/platform/http/limited-form";
import { revokeAllAtProviders } from "@/server/modules/integrations/service";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { integrationOAuth } from "@/server/platform/oauth/integration-oauth";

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

/**
 * The newest daily backup, as stored: sealed with the backup key, so it is useless without it. The
 * archive holds the whole database, so it is served only while one owner exists (ADR-151).
 */
export async function downloadBackupResponse(request: Request): Promise<Response> {
  const now = new Date();
  const { userId } = await recentSession(request, now);
  await enforceRateLimit(getDb(), {
    bucket: `data:backup:${userId}`,
    limit: 5,
    windowSeconds: 600,
  });
  const db = getDb();
  if ((await listOwnerIds(db)).length !== 1) {
    throw errors.conflict("backup_shared", "Backups hold more than one account's data.");
  }
  const [latest] = await db<{ day: string; file_key: string }[]>`
    select day, file_key from backups order by day desc limit 1`;
  const missing = errors.conflict("backup_missing", "No backup yet. Sage takes one every day.");
  if (latest === undefined) throw missing;
  const { day, file_key: fileKey } = latest;
  const bytes = await createProviders(getConfig()).files.get(fileKey);
  if (bytes === undefined) throw missing;
  // Counts as the monthly download, so the reminder restarts from today (ADR-152).
  await withOwner(db, userId, (tx) => recordBackupDownload(tx, { userId, now }));
  log("info", "backup.downloaded", { bytes: bytes.length });
  return new Response(new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }), {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="sage-backup-${day}.bin"`,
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
  const db = getDb();
  // Revoke at the provider, then delete (architecture 06 section 5); a failure never blocks it.
  const notRevoked = await revokeAllAtProviders({
    db,
    userId,
    keyring: createKeyring(config.encryption),
    now,
    oauthFor: (provider) => integrationOAuth(config, provider),
  });
  await deleteAccount({ db, files }, userId);
  log("info", "account.deleted", { notRevokedAtProvider: notRevoked });
  const response = new Response(null, { status: 204 });
  response.headers.append("set-cookie", clearSessionCookie(config));
  return response;
}
