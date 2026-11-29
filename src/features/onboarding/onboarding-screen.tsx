"use client";
/** Onboarding (design 04, section 2): five steps, one question each, then Home. */
import { useState } from "react";
import type { OnboardingAnswers } from "@/contracts/onboarding";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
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
  return (
    <div className="flex items-center justify-between text-accent">
      <Logo size={28} />
      <ol className="flex gap-2" aria-label={`Step ${step + 1} of ${TITLES.length}`}>
        {TITLES.map((title, index) => (
          <li
            key={title}
            aria-current={index === step ? "step" : undefined}
            className={`size-2 rounded-full ${index <= step ? "bg-accent" : "bg-surface-3"}`}
          />
        ))}
      </ol>
    </div>
  );
}

export function OnboardingScreen() {
  const [step, setStep] = useState(0);
  const flow = useOnboarding();
  const { answers, setAnswers, files, drafts, setDrafts, busy, error } = flow;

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
    <main className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col gap-6 px-4 py-8">
      <StepHeader step={step} />
      <h1 className="text-3xl font-semibold">{TITLES[step]}</h1>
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
      <div className="flex flex-wrap justify-between gap-2">
        {step > 0 ? (
          <Button
            variant="secondary"
            size="lg"
            onClick={() => {
              setStep(step - 1);
            }}
          >
            Back
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          {SKIPPABLE.has(step) ? (
            <Button variant="ghost" size="lg" onClick={next}>
              Skip
            </Button>
          ) : null}
          {step === LAST ? (
            <Button variant="primary" size="lg" loading={busy} onClick={() => void flow.finish()}>
              Finish setup
            </Button>
          ) : (
            <Button
              variant="primary"
              size="lg"
              disabled={!canContinue(step, answers, busy) || (step === 3 && isReading)}
              loading={busy}
              onClick={next}
            >
              Continue
            </Button>
          )}
        </div>
      </div>
    </main>
  );
}
