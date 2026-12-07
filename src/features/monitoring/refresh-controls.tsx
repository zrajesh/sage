"use client";
/**
 * Refresh controls for the server-rendered monitoring page: Refresh reads the summary again and
 * keeps the numbers on screen while it does; the failed state's Retry does the same.
 * Public: RefreshButton, LoadFailedBlock.
 */
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { ErrorBlock } from "@/components/ui/surface";

export function RefreshButton() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={isPending}
      onClick={() => {
        startTransition(() => {
          router.refresh();
        });
      }}
    >
      Refresh
    </Button>
  );
}

export function LoadFailedBlock({ requestId }: { requestId: string }) {
  const router = useRouter();
  return (
    <ErrorBlock
      message="Could not load monitoring."
      requestId={requestId}
      onRetry={() => {
        router.refresh();
      }}
    />
  );
}
