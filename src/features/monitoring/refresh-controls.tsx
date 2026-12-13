"use client";
/**
 * Refresh controls for the server-rendered monitoring page: Refresh reads the summary again and
 * keeps the numbers on screen while it does; the failed state's Retry does the same. A refresh that
 * fails keeps the last numbers under a warning instead of replacing them (design 05 section 1).
 * Refresh and both Retries show a spinner until the new read has rendered.
 * Public: RefreshButton, LoadFailedBlock, KeepLastLoaded.
 */
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ErrorBlock } from "@/components/ui/surface";
import { Frame } from "./frame";

/** Reads the page again on the server; `isPending` holds until the new read has rendered. */
function useRefresh(): { isPending: boolean; refresh: () => void } {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const refresh = useCallback(() => {
    startTransition(() => {
      router.refresh();
    });
  }, [router]);
  return { isPending, refresh };
}

export function RefreshButton() {
  const { isPending, refresh } = useRefresh();
  return (
    <Button variant="secondary" size="sm" loading={isPending} onClick={refresh}>
      Refresh
    </Button>
  );
}

export function LoadFailedBlock({ requestId }: { requestId: string | null }) {
  const { isPending, refresh } = useRefresh();
  return (
    <ErrorBlock
      message="Could not load monitoring."
      requestId={requestId}
      onRetry={refresh}
      isRetrying={isPending}
    />
  );
}

/** Shows the loaded sections; after a failed refresh, the previous ones under a warning. */
export function KeepLastLoaded({
  content,
  failedRequestId,
}: {
  content: React.ReactNode | null;
  failedRequestId: string | null;
}) {
  const [lastLoaded, setLastLoaded] = useState(content);
  if (content !== null && content !== lastLoaded) {
    setLastLoaded(content);
  }
  const shown = content ?? lastLoaded;
  const { isPending, refresh } = useRefresh();
  if (shown === null) {
    return (
      <Frame>
        <LoadFailedBlock requestId={failedRequestId} />
      </Frame>
    );
  }
  return (
    <Frame action={<RefreshButton />}>
      {failedRequestId === null ? null : (
        <ErrorBlock
          tone="warning"
          message="Could not refresh. These numbers are from the last time the page loaded."
          requestId={failedRequestId}
          onRetry={refresh}
          isRetrying={isPending}
        />
      )}
      {shown}
    </Frame>
  );
}
