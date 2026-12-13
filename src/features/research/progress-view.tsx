"use client";
/**
 * Research progress (design 04, section 13). Responsibility: show a run's plan card with its steps,
 * the sources found and the step in progress while it runs, offer "Cancel research", and open the
 * report in the Document view once it is ready. Public: ResearchProgress.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { StatusPill, type RunStatus } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Banner, Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { ResearchView } from "@/contracts/research";
import { ElapsedTime } from "@/features/shell/elapsed";
import { LoadView } from "@/features/shell/load-view";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import { usePollWhile } from "@/features/shell/use-poll-while";
import { cancelResearch, fetchResearch } from "./api";
import { currentStepText, isRunning, PLAN_STEPS, progressAnnouncement, stepLabel } from "./format";

const POLL_MS = 3000;

const STATUS: Record<ResearchView["status"], RunStatus> = {
  queued: "running",
  running: "running",
  awaiting_quota: "waiting_quota",
  done: "completed",
  failed: "failed",
  cancelled: "cancelled",
};

function StepList({ step, isActive }: { step: string; isActive: boolean }) {
  const current = PLAN_STEPS.findIndex((name) => name === step);
  const reached = step === "done" ? PLAN_STEPS.length : current;
  return (
    <ol aria-label="Steps" className="flex flex-col gap-2">
      {PLAN_STEPS.map((name, index) => {
        const isDone = index < reached;
        const isCurrent = isActive && index === current;
        const mark = isDone ? "✓" : isCurrent ? "•" : "";
        return (
          <li
            key={name}
            aria-current={isCurrent ? "step" : undefined}
            className={`flex items-center gap-2 text-sm ${isDone || isCurrent ? "text-text" : "text-muted"}`}
          >
            <span
              aria-hidden="true"
              className={`flex size-5 shrink-0 items-center justify-center rounded-full border ${isCurrent ? "border-accent text-accent" : "border-border-strong"}`}
            >
              {mark}
            </span>
            <span className={isCurrent ? "font-medium" : ""}>{stepLabel(name)}</span>
            <span className="sr-only">{isDone ? "(done)" : isCurrent ? "(in progress)" : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

function resumeText(resumeAt: string | null): string {
  if (resumeAt === null) return "Waiting for model limits to reset.";
  const time = new Date(resumeAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `All models for this task are at today's limit. Resumes at ${time}.`;
}

/** Plain words for each stored failure code; an unknown code gets the general sentence only. */
const FAILURE_TEXT: Readonly<Record<string, string>> = {
  no_sources: "No source could be found or read for this topic.",
  no_model: "No model allowed for this task is available.",
  bad_model_output: "The model's answers could not be checked.",
  unreadable_state: "Its saved progress could not be read.",
  retries_exhausted: "It failed several times in a row.",
};

function Outcome({ run }: { run: ResearchView }) {
  const { status, documentId, resumeAt, failureCode } = run;
  if (status === "awaiting_quota") return <Banner>{resumeText(resumeAt)}</Banner>;
  if (status === "failed") {
    const detail = FAILURE_TEXT[failureCode ?? ""];
    const text = `This research stopped before it finished.${detail === undefined ? "" : ` ${detail}`}`;
    return <Banner tone="danger">{text}</Banner>;
  }
  if (status === "cancelled") return <Banner tone="warning">This research was cancelled.</Banner>;
  if (status === "done" && documentId !== null) {
    return (
      <Banner>
        The report is ready.{" "}
        <Link href={`/knowledge/${documentId}`} className="font-medium underline">
          Open report
        </Link>
      </Banner>
    );
  }
  return null;
}

function CancelButton({ id, onCancelled }: { id: string; onCancelled: () => void }) {
  const toast = useToast();
  const [isAsking, setIsAsking] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const confirm = async () => {
    setIsPending(true);
    const isCancelled = await cancelResearch(id);
    setIsPending(false);
    setIsAsking(false);
    if (!isCancelled) toast({ title: "Could not cancel the research", tone: "danger" });
    onCancelled();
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
        description="Sage stops at the current step and keeps no report."
        confirmLabel="Cancel research"
        pending={isPending}
        onConfirm={() => void confirm()}
      />
    </>
  );
}

function PlanCard({ run, onChanged }: { run: ResearchView; onChanged: () => void }) {
  const { id, step, sourcesFound, questions, createdAt } = run;
  const isActive = isRunning(run);
  return (
    <Card
      title="Plan"
      {...(isActive
        ? {
            description: currentStepText(run),
            actions: <CancelButton id={id} onCancelled={onChanged} />,
          }
        : {})}
    >
      <div className="flex flex-col gap-4">
        <StepList step={step} isActive={isActive} />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          <p aria-live="polite">
            {`${sourcesFound.toLocaleString("en")} source${sourcesFound === 1 ? "" : "s"} found`}
          </p>
          {isActive ? (
            <p>
              Elapsed <ElapsedTime since={createdAt} />
            </p>
          ) : null}
        </div>
        {questions.length === 0 ? null : (
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">Questions</h3>
            <ul className="list-disc pl-5 text-sm break-words">
              {questions.map((question) => (
                <li key={question}>{question}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

function ResearchBody({ run, onChanged }: { run: ResearchView; onChanged: () => void }) {
  const { topic, status } = run;
  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">Research</p>
          <h1 className="text-2xl font-semibold break-words">{topic}</h1>
        </div>
        <StatusPill status={STATUS[status]} />
      </header>
      <p role="status" className="sr-only">
        {progressAnnouncement(run)}
      </p>
      <Outcome run={run} />
      <PlanCard run={run} onChanged={onChanged} />
    </>
  );
}

/** Opens the report when a run the owner is watching finishes. */
function useOpenWhenDone(run: ResearchView | undefined) {
  const router = useRouter();
  const wasRunning = useRef(false);
  useEffect(() => {
    if (run === undefined) return;
    const { status, documentId } = run;
    if (wasRunning.current && status === "done" && documentId !== null) {
      router.push(`/knowledge/${documentId}`);
    }
    wasRunning.current = isRunning(run);
  }, [run, router]);
}

export function ResearchProgress({ id }: { id: string }) {
  const load = useCallback(() => fetchResearch(id), [id]);
  const { view, reload } = useLoad(load);
  const run = loadedValue(view);
  const refresh = useCallback(() => void reload(), [reload]);
  usePollWhile(refresh, run !== undefined && isRunning(run), POLL_MS);
  useOpenWhenDone(run);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link
        href="/knowledge"
        className="inline-flex items-center self-start text-sm text-accent underline-offset-2 hover:underline [@media(pointer:coarse)]:min-h-[44px]"
      >
        Back to Knowledge
      </Link>
      <LoadView view={view} what="this research" onRetry={refresh}>
        {(value) => <ResearchBody run={value} onChanged={refresh} />}
      </LoadView>
    </div>
  );
}
