/**
 * Renders a LoadView (design 05, data states). Responsibility: loading placeholder, error block
 * with request ID and Retry, and a warning over content that is still shown when a refresh failed.
 * RefreshIndicator is the small spinner for the section header while fresh data loads over the
 * old; RefreshFailure is the warning alone. Public: LoadView, RefreshIndicator, RefreshFailure.
 * The empty state belongs to the caller's `children`, which knows what "nothing yet" means.
 */
import type { ReactNode } from "react";
import { ErrorBlock, Skeleton } from "@/components/ui/surface";
import type { LoadFailure } from "./load-result";
import type { LoadView as View } from "./use-load";

export function LoadView<T>(props: {
  view: View<T>;
  what: string;
  onRetry: () => void;
  placeholder?: ReactNode;
  children: (value: T) => ReactNode;
}) {
  const { view, what, onRetry, placeholder, children } = props;
  switch (view.kind) {
    case "loading":
      return placeholder ?? <Skeleton className="h-16 w-full" />;
    case "failed": {
      const { failure } = view;
      const { requestId, limitMessage } = failure;
      const message = `Could not load ${what}.${limitMessage === undefined ? "" : ` ${limitMessage}`}`;
      return <ErrorBlock message={message} requestId={requestId} onRetry={onRetry} />;
    }
    case "loaded": {
      const { value, isRefreshing, failure } = view;
      return (
        <div className="flex flex-col gap-3" aria-busy={isRefreshing || undefined}>
          {failure === null ? null : (
            <StaleWarning failure={failure} what={what} onRetry={onRetry} />
          )}
          {children(value)}
        </div>
      );
    }
    default: {
      const unreachable: never = view;
      return unreachable;
    }
  }
}

function StaleWarning(props: { failure: LoadFailure; what: string; onRetry: () => void }) {
  const { failure, what, onRetry } = props;
  const { requestId } = failure;
  return (
    <ErrorBlock
      tone="warning"
      message={`Could not refresh ${what}. What you see may be out of date.`}
      requestId={requestId}
      onRetry={onRetry}
    />
  );
}

/** The out-of-date warning alone, for screens that lay out loaded content themselves. */
export function RefreshFailure<T>(props: { view: View<T>; what: string; onRetry: () => void }) {
  const { view, what, onRetry } = props;
  if (view.kind !== "loaded") return null;
  const { failure } = view;
  return failure === null ? null : <StaleWarning failure={failure} what={what} onRetry={onRetry} />;
}

/** Small spinner for a section header; announces "Updating" to screen readers. */
export function RefreshIndicator<T>({ view }: { view: View<T> }) {
  const isRefreshing = "isRefreshing" in view && view.isRefreshing;
  // The space is kept while idle so the header does not move when the spinner appears.
  if (!isRefreshing) return <span aria-hidden="true" className="inline-block size-4" />;
  return (
    <span role="status" className="inline-flex size-4 items-center justify-center">
      <span
        aria-hidden="true"
        className="size-3.5 animate-spin rounded-full border-2 border-border-strong border-t-transparent motion-reduce:animate-none"
      />
      <span className="sr-only">Updating</span>
    </span>
  );
}
