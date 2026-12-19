/**
 * fetch for the app's own API. A 401 means the session ended, so go to sign-in. A 403
 * `reauth_required` (a permission or key change after a sign-in older than 15 minutes, ADR-137)
 * raises REAUTH_EVENT, which the shell answers with its "Sign in again" dialog; callers that show
 * their own notice pass `{ reauthPrompt: false }`.
 * Public: apiFetch, isReauthBody, REAUTH_EVENT.
 */
import { muteErrorToasts } from "@/components/ui/toast-mute";
import { REAUTH_REQUIRED } from "@/contracts/reauth";

export const REAUTH_EVENT = "sage:reauth-required";
const REAUTH_TOAST_MUTE_MS = 1500;

/** True when an error body carries the `reauth_required` code. */
export function isReauthBody(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return false;
  const error: unknown = Reflect.get(body, "error");
  return (
    typeof error === "object" && error !== null && Reflect.get(error, "code") === REAUTH_REQUIRED
  );
}

async function announceReauth(response: Response): Promise<void> {
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (!isReauthBody(body)) return;
  // The dialog explains what happened, so the caller's failure toast would only repeat it.
  muteErrorToasts(REAUTH_TOAST_MUTE_MS);
  window.dispatchEvent(new Event(REAUTH_EVENT));
}

export async function apiFetch(
  input: string,
  init?: RequestInit,
  options: { reauthPrompt?: boolean } = {},
): Promise<Response> {
  const { reauthPrompt = true } = options;
  const response = await fetch(input, init);
  if (response.status === 401) {
    window.location.assign("/sign-in");
  }
  if (response.status === 403 && reauthPrompt) await announceReauth(response);
  return response;
}
