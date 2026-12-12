/** Sign-out: ends the server session, clears what this device kept for the owner, and leaves. */
import { CAPTURE_KEY } from "@/features/capture/queue";
import { clearChatDrafts } from "@/features/chat/start";

export async function signOut(): Promise<void> {
  await fetch("/api/v1/auth/logout", { method: "POST" }).catch(() => undefined);
  try {
    window.localStorage.removeItem(CAPTURE_KEY);
  } catch {
    // Storage can be blocked; the session is already ended on the server.
  }
  clearChatDrafts();
  window.location.assign("/sign-in");
}
