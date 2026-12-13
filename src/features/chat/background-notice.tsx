"use client";
/**
 * Background answer for a chat (design 04 section 5, ADR-053): the quota banner's "Run in background
 * when available" action, and the line that links to the run while it answers. The answer itself
 * arrives as an ordinary reply when the run completes.
 * Public: QuotaNotice, BackgroundRunNotice, resetTime.
 */
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Banner } from "@/components/ui/surface";
import type { ChatBackgroundRun } from "@/contracts/chat";

export function resetTime(resetAt: string): string {
  return new Date(resetAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function QuotaNotice(props: { resetAt: string; onBackground: () => Promise<boolean> }) {
  const { resetAt, onBackground } = props;
  const [isBusy, setBusy] = useState(false);
  const [isFailed, setFailed] = useState(false);
  const start = async () => {
    setBusy(true);
    const isStarted = await onBackground();
    setBusy(false);
    setFailed(!isStarted);
  };
  return (
    <Banner tone="info">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          All models for this task are at today&apos;s limit. Resumes at {resetTime(resetAt)}.
        </span>
        <Button size="sm" disabled={isBusy} onClick={() => void start()}>
          Run in background when available
        </Button>
      </div>
      {isFailed ? (
        <p role="alert" className="mt-2 text-sm">
          Could not move this to the background. Try again.
        </p>
      ) : null}
    </Banner>
  );
}

const ACTIVE = new Set(["queued", "running", "awaiting_quota", "awaiting_approval"]);

export function isBackgroundActive(run: ChatBackgroundRun | null): boolean {
  return run !== null && ACTIVE.has(run.status);
}

export function BackgroundRunNotice({ run }: { run: ChatBackgroundRun }) {
  const { id, status, errorCode, resumeAt } = run;
  const href = `/activity/runs/${id}`;
  if (!ACTIVE.has(status)) {
    return (
      <p className="px-3 text-sm text-muted">
        The background answer did not finish.{" "}
        <Link href={href} className="text-accent underline underline-offset-2">
          View details
        </Link>
      </p>
    );
  }
  const waitingFor = errorCode === "rate_limited" ? "a connected service" : "a model";
  const waiting =
    status === "awaiting_quota" && resumeAt !== null
      ? ` Waiting for ${waitingFor} until ${resetTime(resumeAt)}.`
      : "";
  return (
    <p className="px-3 text-sm text-muted" aria-live="polite">
      Moved to background.{waiting} You can write here again once the answer arrives.{" "}
      <Link href={href} className="text-accent underline underline-offset-2">
        View progress
      </Link>
    </p>
  );
}
