"use client";
/**
 * Plan card (design 02; AGT-3): the numbered steps of a reply's plan for a complex request, each
 * with its status icon and the steps it needs; the next step is highlighted; completion criteria
 * show on expand. A chat plan is not run step by step, so every step reads as planned.
 * Public: PlanCard.
 */
import { useId, useState } from "react";
import type { Plan } from "@/contracts/chat";
import { Button } from "@/components/ui/button";

type Step = Plan["steps"][number];

function needs(dependsOn: readonly number[]): string {
  if (dependsOn.length === 0) return "";
  const list = dependsOn.map(String);
  const last = list.pop() ?? "";
  return list.length === 0 ? `After step ${last}` : `After steps ${list.join(", ")} and ${last}`;
}

function PlanStep({ step, isNext, isOpen }: { step: Step; isNext: boolean; isOpen: boolean }) {
  const { number, title, dependsOn, done } = step;
  const after = needs(dependsOn);
  return (
    <li
      className={[
        "flex gap-3 rounded-md px-2 py-2",
        isNext ? "bg-accent-soft ring-1 ring-accent" : "",
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border-strong text-xs text-muted"
      >
        {number}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words">
          <span className="sr-only">{`Step ${String(number)}, planned${isNext ? ", next" : ""}: `}</span>
          {title}
          {isNext ? (
            <span className="ml-2 text-xs font-medium text-accent-soft-fg">Next</span>
          ) : null}
        </p>
        {after === "" ? null : <p className="text-xs text-muted">{after}</p>}
        {isOpen ? <p className="mt-1 text-sm text-muted">{`Done when: ${done}`}</p> : null}
      </div>
    </li>
  );
}

export function PlanCard({ plan }: { plan: Plan }) {
  const { steps } = plan;
  const [isOpen, setIsOpen] = useState(false);
  const headingId = useId();
  const listId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="mb-2 w-full max-w-[85%] rounded-lg border border-border bg-surface p-3 text-sm"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="font-medium">
          {`Plan, ${String(steps.length)} steps`}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={isOpen}
          aria-controls={listId}
          onClick={() => {
            setIsOpen((open) => !open);
          }}
        >
          {isOpen ? "Hide completion criteria" : "Show completion criteria"}
        </Button>
      </div>
      <ol id={listId} className="flex flex-col gap-1">
        {steps.map((step, index) => (
          <PlanStep key={step.number} step={step} isNext={index === 0} isOpen={isOpen} />
        ))}
      </ol>
    </section>
  );
}
