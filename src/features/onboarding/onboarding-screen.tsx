"use client";
/**
 * Onboarding (design 04 section 2, design 06 section 5): five steps, one question each, then Home.
 * Step dots on wider screens; on phones a progress bar at the top and a sticky bottom action bar.
 */
import { useEffect, useRef, useState } from "react";
import type { OnboardingAnswers } from "@/contracts/onboarding";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress";
import { Banner } from "@/components/ui/surface";
import { ReviewStep } from "./review-step";
import { AboutStep, NotesStep, ProjectsStep, StyleStep } from "./steps";
import { useOnboarding } from "./use-onboarding";

const TITLES = [
  "Tell Sage about yourself",
  "How do you like answers?",
  "What are you working on?",
  "Bring your notes",
  "Confirm what Sage remembers",
];
const LAST = TITLES.length - 1;
const SKIPPABLE = new Set([2, 3]);

function canContinue(step: number, answers: OnboardingAnswers, busy: boolean): boolean {
  if (busy) return false;
  const { name, timeZone, projects } = answers;
  if (step === 0) return name.trim() !== "" && timeZone.trim() !== "";
  if (step === 2) return projects.every((project) => project.name.trim() !== "");
  return true;
}

function StepHeader({ step }: { step: number }) {
  const label = `Step ${step + 1} of ${TITLES.length}`;
  return (
    <div className="flex flex-col gap-4">
      <div className="sm:hidden">
        <ProgressBar value={step + 1} max={TITLES.length} label={label} />
      </div>
      <div className="flex items-center justify-between text-accent">
        <Logo size={28} />
        <ol className="hidden gap-2 sm:flex" aria-label={label}>
          {TITLES.map((title, index) => (
            <li
              key={title}
              aria-current={index === step ? "step" : undefined}
              className={`size-2 rounded-full ${index <= step ? "bg-accent" : "bg-surface-3"}`}
            >
              <span className="sr-only">{title}</span>
            </li>
          ))}
        </ol>
        <p className="font-mono text-sm text-muted sm:hidden" aria-hidden="true">
          {step + 1}/{TITLES.length}
        </p>
      </div>
    </div>
  );
}

type StepActionsProps = {
  step: number;
  isBlocked: boolean;
  canContinue: boolean;
  busy: boolean;
  onBack: () => void;
  onSkip: () => void;
  onNext: () => void;
  onFinish: () => void;
};

function StepActions(props: StepActionsProps) {
  const { step, isBlocked, canContinue: isReady, busy, onBack, onSkip, onNext, onFinish } = props;
  return (
    <div
      className={
        "sticky bottom-0 -mx-4 mt-auto flex flex-wrap justify-between gap-2 border-t border-border bg-bg px-4 pt-3 pb-[max(calc(var(--spacing)*3),env(safe-area-inset-bottom))] " +
        "sm:static sm:mx-0 sm:mt-0 sm:border-0 sm:bg-transparent sm:p-0"
      }
    >
      {step > 0 ? (
        <Button variant="secondary" size="lg" disabled={busy} onClick={onBack}>
          Back
        </Button>
      ) : (
        <span />
      )}
      <div className="flex gap-2">
        {SKIPPABLE.has(step) ? (
          <Button variant="ghost" size="lg" disabled={isBlocked} onClick={onSkip}>
            Skip
          </Button>
        ) : null}
        {step === LAST ? (
          <Button variant="primary" size="lg" loading={busy} onClick={onFinish}>
            Finish setup
          </Button>
        ) : (
          <Button
            variant="primary"
            size="lg"
            disabled={!isReady || isBlocked}
            loading={busy}
            onClick={onNext}
          >
            Continue
          </Button>
        )}
      </div>
    </div>
  );
}

export function OnboardingScreen() {
  const [step, setStep] = useState(0);
  const flow = useOnboarding();
  const { answers, setAnswers, files, drafts, setDrafts, busy, error } = flow;
  const heading = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    heading.current?.focus();
  }, [step]);

  const next = () => {
    flow.clearError();
    if (step < LAST - 1) {
      setStep(step + 1);
      return;
    }
    void flow.prepareReview().then((ready) => {
      if (ready) setStep(LAST);
    });
  };
  const isReading = files.some(({ state }) => state === "reading");

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col gap-6 px-4 pt-6 sm:py-8">
      <StepHeader step={step} />
      <h1 ref={heading} tabIndex={-1} className="text-3xl font-semibold focus:outline-none">
        {TITLES[step]}
      </h1>
      {error === undefined ? null : <Banner tone="danger">{error}</Banner>}
      {busy && step === LAST ? (
        <p role="status" className="text-muted">
          Setting up your workspace…
        </p>
      ) : null}
      {step === 0 ? <AboutStep answers={answers} onChange={setAnswers} /> : null}
      {step === 1 ? <StyleStep answers={answers} onChange={setAnswers} /> : null}
      {step === 2 ? <ProjectsStep answers={answers} onChange={setAnswers} /> : null}
      {step === 3 ? <NotesStep files={files} onPick={flow.pickFiles} /> : null}
      {step === LAST ? <ReviewStep drafts={drafts} onChange={setDrafts} /> : null}
      <StepActions
        step={step}
        isBlocked={busy || (step === 3 && isReading)}
        canContinue={canContinue(step, answers, busy)}
        busy={busy}
        onBack={() => {
          setStep(step - 1);
        }}
        onSkip={() => {
          if (step === 2) setAnswers({ ...answers, projects: [] });
          next();
        }}
        onNext={next}
        onFinish={() => void flow.finish()}
      />
    </main>
  );
}
