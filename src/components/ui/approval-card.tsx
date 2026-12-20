"use client";
/**
 * Approval card (design 02, section 7). Responsibility: show exactly what Sage wants to do and let
 * the owner approve, edit or reject. Approve is never autofocused. Expired approvals are inert.
 * Untrusted sources the run read are listed; any that screening flagged carry a "Flagged" badge and
 * a warning line (security 4 rule 7, ADR-142). A compact card that cuts the input short keeps
 * Approve off until the owner has shown the full input (ADR-156). While a decision is being sent the
 * pressed button is busy and the others wait. On narrow screens the actions stack full width with
 * Approve at the bottom (design 06, section 5).
 * Public: ApprovalCard.
 */
import Link from "next/link";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Badge } from "./badge";
import { Button } from "./button";

export type ApprovalCardProps = {
  actionSentence: string;
  /** Who asked for the action (TOOL-4); href opens the chat or run. */
  requester: { label: string; href?: string };
  risk: "low" | "medium" | "high";
  input: string;
  untrustedSources?: string[];
  /** Of the untrusted sources, those screening flagged as a likely injection. */
  flaggedSources?: string[];
  expiresAt: string;
  isExpired: boolean;
  onApprove: () => void;
  onReject: () => void;
  onEdit?: () => void;
  /** Home shows a short preview of the input (design 04, section 3: compact cards). */
  isCompact?: boolean;
  /** The card's heading level where it sits (default 3; 2 directly under a page heading). */
  headingLevel?: 2 | 3;
  /** The decision being sent, if any: its button is busy and every action waits. */
  pending?: "approved" | "rejected" | undefined;
};

const RISK_TONE = { low: "info", medium: "warning", high: "danger" } as const;

/** The "Read untrusted sources" list, with screening's flags (a signal, never a barrier). */
function UntrustedSources(props: { sources: string[]; flagged: string[] }) {
  const { sources, flagged } = props;
  if (sources.length === 0) {
    return null;
  }
  const isAnyFlagged = sources.some((source) => flagged.includes(source));
  return (
    <div>
      <p className="text-sm font-medium">Read untrusted sources</p>
      {isAnyFlagged ? (
        <p className="text-sm text-danger">
          Screening found text that may try to steer Sage. Check this action closely.
        </p>
      ) : null}
      <ul className="list-disc pl-5 text-sm text-muted">
        {sources.map((source) => (
          <li key={source}>
            {source}
            {flagged.includes(source) ? (
              <>
                {" "}
                <Badge tone="danger">Flagged</Badge>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Whether the clamped input block hides part of the input; rechecked when its size changes. */
function useIsClipped(isClamped: boolean) {
  const ref = useRef<HTMLPreElement>(null);
  const [isClipped, setIsClipped] = useState(isClamped);
  useEffect(() => {
    const element = ref.current;
    if (!isClamped || element === null) {
      setIsClipped(false);
      return;
    }
    const measure = () => {
      const { scrollHeight, clientHeight } = element;
      setIsClipped(scrollHeight > clientHeight + 1);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [isClamped]);
  return { ref, isClipped };
}

/** The action's input; a clamped block that hides part of it offers to show it all. */
function InputBlock(props: {
  input: string;
  inputRef: RefObject<HTMLPreElement | null>;
  isClamped: boolean;
  isHidden: boolean;
  onShowAll: () => void;
}) {
  const { input, inputRef, isClamped, isHidden, onShowAll } = props;
  return (
    <>
      <pre
        ref={inputRef}
        className={`overflow-x-auto rounded-md bg-surface-2 p-3 font-mono text-sm whitespace-pre-wrap ${
          isClamped ? "line-clamp-3" : ""
        }`}
      >
        {input}
      </pre>
      {isHidden ? (
        <div className="flex flex-col items-start gap-1">
          <Button size="sm" variant="ghost" onClick={onShowAll}>
            Show full input
          </Button>
          <p className="text-sm text-muted">Show the full input before approving.</p>
        </div>
      ) : null}
    </>
  );
}

export function ApprovalCard(props: ApprovalCardProps) {
  const { untrustedSources = [], flaggedSources = [], isExpired, risk } = props;
  const { actionSentence, input, expiresAt } = props;
  const { onApprove, onReject, onEdit, isCompact = false, headingLevel = 3, requester } = props;
  const { pending } = props;
  const isWaiting = isExpired || pending !== undefined;
  const { label: requesterLabel, href: requesterHref } = requester;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const [isShowingAll, setIsShowingAll] = useState(false);
  const isClamped = isCompact && !isShowingAll;
  const { ref: inputRef, isClipped } = useIsClipped(isClamped);
  const isHidden = isClamped && isClipped;
  return (
    <section
      aria-label={`Approval needed: ${actionSentence}`}
      className="overflow-hidden rounded-md border border-warning bg-surface"
    >
      <header className="flex items-center justify-between gap-2 bg-warning-soft px-4 py-2 text-warning-soft-fg">
        <Heading className="font-semibold">Approval needed</Heading>
        {isExpired ? (
          <Badge tone="neutral">Expired</Badge>
        ) : (
          <Badge tone={RISK_TONE[risk]}>{risk} risk</Badge>
        )}
      </header>
      <div className="flex flex-col gap-3 p-4">
        <div>
          <p className="font-medium">{actionSentence}</p>
          <p className="text-sm text-muted">
            Requested by{" "}
            {requesterHref === undefined ? (
              requesterLabel
            ) : (
              <Link
                href={requesterHref}
                className="inline-flex items-center text-accent underline coarse:min-h-tap"
              >
                {requesterLabel}
              </Link>
            )}
          </p>
        </div>
        <InputBlock
          input={input}
          inputRef={inputRef}
          isClamped={isClamped}
          isHidden={isHidden}
          onShowAll={() => {
            setIsShowingAll(true);
          }}
        />
        <UntrustedSources sources={untrustedSources} flagged={flaggedSources} />
        <p className="text-sm text-muted">
          {isExpired ? "This approval has expired." : `Expires ${expiresAt}`}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button disabled={isWaiting} loading={pending === "rejected"} onClick={onReject}>
            Reject
          </Button>
          {onEdit === undefined ? null : (
            <Button disabled={isWaiting} onClick={onEdit}>
              Edit
            </Button>
          )}
          <Button
            variant="primary"
            disabled={isWaiting || isHidden}
            loading={pending === "approved"}
            onClick={onApprove}
          >
            Approve
          </Button>
        </div>
      </div>
    </section>
  );
}
