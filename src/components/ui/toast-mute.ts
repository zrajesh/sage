/**
 * A short mute for error toasts. A reply that opens its own explaining dialog (sign in again,
 * ADR-137) would otherwise also show the caller's generic "Could not save" with a Retry that fails.
 * Kept apart from toast.tsx so callers of the API client do not load the toast component.
 * Public: muteErrorToasts, areErrorToastsMuted.
 */
let mutedUntil = 0;

export function muteErrorToasts(ms: number): void {
  mutedUntil = Date.now() + ms;
}

export function areErrorToastsMuted(): boolean {
  return Date.now() < mutedUntil;
}
