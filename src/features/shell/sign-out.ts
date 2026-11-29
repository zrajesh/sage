/** Sign-out: ends the server session, clears what this device kept for the owner, and leaves. */
export const CAPTURE_KEY = "sage-capture-queue";

export async function signOut(): Promise<void> {
  await fetch("/api/v1/auth/logout", { method: "POST" }).catch(() => undefined);
  try {
    window.localStorage.removeItem(CAPTURE_KEY);
  } catch {
    // Storage can be blocked; the session is already ended on the server.
  }
  window.location.assign("/sign-in");
}
