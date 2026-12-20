/**
 * Data export client (ACC-5; ADR-097). Downloads the archive through a same-origin POST, so the
 * origin check and recent sign-in rule apply; deletes a category or the account (ACC-6).
 * Downloads the newest sealed backup the same way (ADR-151).
 * Public: exportData, downloadBackup, needsReauth, deleteDataCategory, deleteWholeAccount.
 */
import {
  BACKUP_DOWNLOAD_URL,
  CATEGORIES_URL,
  DELETE_ACCOUNT_PHRASE,
  DELETE_ACCOUNT_URL,
  deletedCountSchema,
  EXPORT_URL,
  type DataCategory,
} from "@/contracts/data";
import { apiFetch, isReauthBody } from "@/features/shell/api-fetch";

/** These cards show their own "Sign in again" notice, so the shell's dialog stays closed. */
const NOTICE_SHOWN_HERE = { reauthPrompt: false };

export type ExportOutcome = "downloaded" | "reauth" | "failed";

/** True when the failure body says the sign-in is too old. */
export async function needsReauth(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  return isReauthBody(await response.json().catch(() => null));
}

function fileNameOf(response: Response, fallback: string): string {
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="([^"]+)"/u.exec(disposition);
  return match?.[1] ?? fallback;
}

function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before the URL is released.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}

async function download(input: { url: string; fallback: string }): Promise<Response | "saved"> {
  const { url, fallback } = input;
  const response = await apiFetch(url, { method: "POST" }, NOTICE_SHOWN_HERE).catch(() =>
    Response.error(),
  );
  if (!response.ok) return response;
  const blob = await response.blob().catch(() => undefined);
  if (blob === undefined) return Response.error();
  saveBlob(blob, fileNameOf(response, fallback));
  return "saved";
}

export async function exportData(): Promise<ExportOutcome> {
  const result = await download({ url: EXPORT_URL, fallback: "sage-export.zip" });
  if (result === "saved") return "downloaded";
  return (await needsReauth(result)) ? "reauth" : "failed";
}

function errorCodeOf(body: unknown): unknown {
  const error: unknown =
    typeof body === "object" && body !== null ? Reflect.get(body, "error") : null;
  return typeof error === "object" && error !== null ? Reflect.get(error, "code") : null;
}

export type BackupOutcome = ExportOutcome | "missing";

export async function downloadBackup(): Promise<BackupOutcome> {
  const result = await download({ url: BACKUP_DOWNLOAD_URL, fallback: "sage-backup.bin" });
  if (result === "saved") return "downloaded";
  if (result.status === 409) {
    const code = errorCodeOf(await result.json().catch(() => null));
    return code === "backup_missing" ? "missing" : "failed";
  }
  return (await needsReauth(result)) ? "reauth" : "failed";
}

export type DeleteOutcome = { kind: "deleted"; count: number } | { kind: "reauth" | "failed" };

export async function deleteDataCategory(category: DataCategory): Promise<DeleteOutcome> {
  const response = await apiFetch(
    `${CATEGORIES_URL}/${encodeURIComponent(category)}`,
    { method: "DELETE" },
    NOTICE_SHOWN_HERE,
  ).catch(() => undefined);
  if (response === undefined) return { kind: "failed" };
  if (!response.ok) return { kind: (await needsReauth(response)) ? "reauth" : "failed" };
  const { success, data } = deletedCountSchema.safeParse(await response.json().catch(() => null));
  return success ? { kind: "deleted", count: data.deleted } : { kind: "failed" };
}

export async function deleteWholeAccount(): Promise<"deleted" | "reauth" | "failed"> {
  const response = await apiFetch(
    DELETE_ACCOUNT_URL,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: DELETE_ACCOUNT_PHRASE }),
    },
    NOTICE_SHOWN_HERE,
  ).catch(() => undefined);
  if (response === undefined) return "failed";
  if (response.ok) return "deleted";
  return (await needsReauth(response)) ? "reauth" : "failed";
}
