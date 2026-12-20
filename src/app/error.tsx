"use client";
/**
 * Fallback for a page outside the signed-in app (sign-in, onboarding) that fails while rendering.
 * The root layout only writes the document, so the framework's own last-resort page covers it.
 */
import { ErrorFallback } from "@/features/shell/error-fallback";

export default function RootError(props: { error: unknown; retry: () => void }) {
  const { error, retry } = props;
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <ErrorFallback error={error} retry={retry} />
    </main>
  );
}
