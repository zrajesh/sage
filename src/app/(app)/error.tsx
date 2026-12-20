"use client";
/** A signed-in screen that fails while rendering keeps the app shell and shows the fallback. */
import { ErrorFallback } from "@/features/shell/error-fallback";

export default function AppError(props: { error: unknown; retry: () => void }) {
  const { error, retry } = props;
  return <ErrorFallback error={error} retry={retry} />;
}
