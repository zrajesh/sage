/**
 * Data export client (ACC-5; ADR-097). Downloads the archive through a same-origin POST, so the
 * origin check and recent sign-in rule apply; deletes a category or the account (ACC-6).
 * Public: exportData, needsReauth, deleteDataCategory, deleteWholeAccount.
 */
import {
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

function fileNameOf(response: Response): string {
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="([^"]+)"/u.exec(disposition);
  return match?.[1] ?? "sage-export.zip";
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

export async function exportData(): Promise<ExportOutcome> {
  const response = await apiFetch(EXPORT_URL, { method: "POST" }, NOTICE_SHOWN_HERE).catch(
    () => undefined,
  );
  if (response === undefined) return "failed";
  if (!response.ok) return (await needsReauth(response)) ? "reauth" : "failed";
  const blob = await response.blob().catch(() => undefined);
  if (blob === undefined) return "failed";
  saveBlob(blob, fileNameOf(response));
  return "downloaded";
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
