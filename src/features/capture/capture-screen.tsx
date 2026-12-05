"use client";
/**
 * Quick capture screen (design 04 section 22): full screen on phones with a large field and a
 * full-width Save; below it, captures still waiting on this device with a "Will sync when online"
 * badge, and refused ones with the reason and Discard. Public: CaptureScreen.
 */
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/surface";
import { useEffect } from "react";
import { CaptureForm } from "./capture-form";
import { useCaptureOwner } from "./owner";
import { sharedText, type CaptureItem } from "./queue";
import { discardCapture, useQueuedCaptures } from "./sync";

function WaitingItem({ item }: { item: CaptureItem }) {
  const { id, ownerId, kind, text, failure } = item;
  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium">{kind === "note" ? "Note" : "Task"}</span>
        {failure === null ? (
          <Badge tone="warning">Will sync when online</Badge>
        ) : (
          <Badge tone="danger">Not saved</Badge>
        )}
      </div>
      <p className="line-clamp-3 break-words whitespace-pre-wrap text-sm text-muted">{text}</p>
      {failure === null ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-danger-soft-fg">{failure}</p>
          <Button
            size="sm"
            variant="destructive-ghost"
            onClick={() => {
              discardCapture({ ownerId, id });
            }}
          >
            Discard
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * Drops what another app shared from the address as soon as the screen has it, so the shared text
 * does not stay in the address bar and browser history (task 4.7 finding 12). History only: a
 * navigation would need the network, and capturing works offline.
 */
function useClearSharedAddress(hasShared: boolean): void {
  useEffect(() => {
    if (hasShared) window.history.replaceState(null, "", "/capture");
  }, [hasShared]);
}

export function CaptureScreen({ shared }: { shared: readonly (string | undefined)[] }) {
  const waiting = useQueuedCaptures(useCaptureOwner());
  const initialText = sharedText(shared);
  useClearSharedAddress(initialText !== "");
  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold">Quick capture</h1>
        <p className="text-muted">Write it down now, sort it out later.</p>
      </header>
      <CaptureForm layout="page" initialText={initialText} isMessage={initialText !== ""} />
      {waiting.length === 0 ? null : (
        <Card title="On this device" description="Sent as soon as Sage can be reached.">
          <ul aria-label="Captures on this device">
            {waiting.map((item) => (
              <WaitingItem key={item.id} item={item} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
