/**
 * Test-only page for the error boundary: a part that fails in the browser on request, so the
 * fallback and Try again can be checked. A 404 unless test sign-in is enabled (never in production).
 */
import { notFound } from "next/navigation";
import { getConfig } from "@/server/platform/config/config";
import { FailOnce } from "./fail-once";

export const dynamic = "force-dynamic";

export default function ErrorProbePage() {
  if (!getConfig().isTestSignInEnabled) notFound();
  return <FailOnce />;
}
