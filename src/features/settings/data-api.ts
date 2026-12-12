/**
 * Data export client (ACC-5; ADR-097). Downloads the archive through a same-origin POST, so the
 * origin check and recent sign-in rule apply. Public: exportData, ExportOutcome.
 */
import { EXPORT_URL, REAUTH_REQUIRED } from "@/contracts/data";
import { apiFetch } from "@/features/shell/api-fetch";

export type ExportOutcome = "downloaded" | "reauth" | "failed";

/** True when the failure body says the sign-in is too old. */
export async function needsReauth(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  const body: unknown = await response.json().catch(() => null);
  if (typeof body !== "object" || body === null) return false;
  const error: unknown = Reflect.get(body, "error");
  return (
    typeof error === "object" && error !== null && Reflect.get(error, "code") === REAUTH_REQUIRED
  );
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
  const response = await apiFetch(EXPORT_URL, { method: "POST" }).catch(() => undefined);
  if (response === undefined) return "failed";
  if (!response.ok) return (await needsReauth(response)) ? "reauth" : "failed";
  const blob = await response.blob().catch(() => undefined);
  if (blob === undefined) return "failed";
  saveBlob(blob, fileNameOf(response));
  return "downloaded";
}
