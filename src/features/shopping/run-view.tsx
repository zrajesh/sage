"use client";
/**
 * Shopping run page (design 04, section 13a). Responsibility: show a run's progress while it works
 * (step, pages read, "Cancel research"), the one question Sage asks when the request names no
 * product, why a run stopped, and the comparison once it is ready, with a link to the copy filed in
 * Knowledge. Public: ShoppingRunView.
 */
import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { StatusPill, type RunStatus } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Banner, Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { ComparedProduct, ShoppingDetail, ShoppingView } from "@/contracts/shopping";
import { LoadView } from "@/features/shell/load-view";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import { usePollWhile } from "@/features/shell/use-poll-while";
import { cancelShopping, fetchShopping } from "./api";
import { isRunning, progressAnnouncement, stepText } from "./format";
import { ShoppingReportView } from "./report-view";
import { WatchPrice } from "./watch-price";

const POLL_MS = 3000;

const STATUS: Record<ShoppingView["status"], RunStatus> = {
  queued: "running",
  running: "running",
  awaiting_quota: "waiting_quota",
  needs_input: "needs_input",
  done: "completed",
  failed: "failed",
  cancelled: "cancelled",
};

const FAILURE_TEXT: Readonly<Record<string, string>> = {
  no_products: "No store page could be read for this request.",
  no_model: "No model allowed for this task is available.",
  bad_model_output: "The model's answers could not be checked.",
};

function resumeText(resumeAt: string | null): string {
  if (resumeAt === null) return "Waiting for model limits to reset.";
  const time = new Date(resumeAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `All models for this task are at today's limit. Resumes at ${time}.`;
}

function Outcome({ run }: { run: ShoppingView }) {
  const { status, resumeAt, failureCode, question, documentId } = run;
  switch (status) {
    case "awaiting_quota":
      return <Banner>{resumeText(resumeAt)}</Banner>;
    case "failed": {
      const detail = FAILURE_TEXT[failureCode ?? ""] ?? "It stopped before it finished.";
      return <Banner tone="danger">{`This research stopped. ${detail}`}</Banner>;
    }
    case "cancelled":
      return <Banner tone="warning">This research was cancelled.</Banner>;
    case "needs_input":
      return (
        <Banner tone="warning">
          {`${question ?? "Sage needs more detail."} Start a new purchase research with that in your request.`}
        </Banner>
      );
    case "done":
      return documentId === null ? null : (
        <Banner>
          The comparison is saved in Knowledge.{" "}
          <Link href={`/knowledge/${documentId}`} className="font-medium underline">
            Open in Knowledge
          </Link>
        </Banner>
      );
    case "queued":
    case "running":
      return null;
  }
}

/** `onCancelled` reloads the run; the button is gone afterwards, so the caller moves focus. */
function CancelButton(props: { id: string; onCancelled: () => Promise<void> }) {
  const { id, onCancelled } = props;
  const toast = useToast();
  const [isAsking, setIsAsking] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const confirm = async () => {
    setIsPending(true);
    const isCancelled = await cancelShopping(id);
    setIsPending(false);
    setIsAsking(false);
    if (isCancelled) toast({ title: "Research cancelled", tone: "success" });
    else toast({ title: "Could not cancel the research", tone: "danger" });
    await onCancelled();
  };
  return (
    <>
      <Button
        onClick={() => {
          setIsAsking(true);
        }}
      >
        Cancel research
      </Button>
      <ConfirmDialog
        open={isAsking}
        onClose={() => {
          setIsAsking(false);
        }}
        title="Cancel this research?"
        description="Sage stops at the current step and keeps no comparison."
        confirmLabel="Cancel research"
        pending={isPending}
        onConfirm={() => void confirm()}
      />
    </>
  );
}

function RunBody({ run, onChanged }: { run: ShoppingDetail; onChanged: () => Promise<void> }) {
  const { id, request, status, report, watches } = run;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const afterCancel = async () => {
    await onChanged();
    headingRef.current?.focus();
  };
  const watchSlot = (product: ComparedProduct) => (
    <WatchPrice
      runId={id}
      product={product}
      watch={watches.find(({ productKey }) => productKey === product.key)}
      onWatched={onChanged}
    />
  );
  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">Shopping research</p>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-semibold break-words focus:outline-none"
          >
            {request}
          </h1>
        </div>
        <StatusPill status={STATUS[status]} />
      </header>
      <p role="status" className="sr-only">
        {progressAnnouncement(run)}
      </p>
      <Outcome run={run} />
      {isRunning(run) ? (
        <Card
          title="Progress"
          description={stepText(run)}
          actions={<CancelButton id={id} onCancelled={afterCancel} />}
        />
      ) : null}
      {report === null ? null : <ShoppingReportView report={report} watchSlot={watchSlot} />}
    </>
  );
}

export function ShoppingRunView({ id }: { id: string }) {
  const load = useCallback(() => fetchShopping(id), [id]);
  const { view, reload } = useLoad(load);
  const run = loadedValue(view);
  const refresh = useCallback(() => void reload(), [reload]);
  usePollWhile(refresh, run !== undefined && isRunning(run), POLL_MS);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <Link
        href="/knowledge"
        className="inline-flex items-center self-start text-sm text-accent underline-offset-2 hover:underline [@media(pointer:coarse)]:min-h-[44px]"
      >
        Back to Knowledge
      </Link>
      <LoadView view={view} what="this shopping research" onRetry={refresh}>
        {(value) => <RunBody run={value} onChanged={reload} />}
      </LoadView>
    </div>
  );
}
