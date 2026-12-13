"use client";
/**
 * Approval card (design 02, section 7). Responsibility: show exactly what Sage wants to do and let
 * the owner approve, edit or reject. Approve is never autofocused. Expired approvals are inert.
 * Public: ApprovalCard.
 */
import Link from "next/link";
import { Badge } from "./badge";
import { Button } from "./button";

export type ApprovalCardProps = {
  actionSentence: string;
  /** Who asked for the action (TOOL-4); href opens the chat or run. */
  requester: { label: string; href?: string };
  risk: "low" | "medium" | "high";
  input: string;
  untrustedSources?: string[];
  expiresAt: string;
  isExpired: boolean;
  onApprove: () => void;
  onReject: () => void;
  onEdit?: () => void;
  /** Home shows a short preview of the input (design 04, section 3: compact cards). */
  isCompact?: boolean;
  /** The card's heading level where it sits (default 3; 2 directly under a page heading). */
  headingLevel?: 2 | 3;
};

const RISK_TONE = { low: "info", medium: "warning", high: "danger" } as const;

export function ApprovalCard(props: ApprovalCardProps) {
  const { untrustedSources, isExpired, risk, actionSentence, input, expiresAt } = props;
  const { onApprove, onReject, onEdit, isCompact = false, headingLevel = 3, requester } = props;
  const { label: requesterLabel, href: requesterHref } = requester;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const sources = untrustedSources ?? [];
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
                className="inline-flex items-center text-accent underline [@media(pointer:coarse)]:min-h-[44px]"
              >
                {requesterLabel}
              </Link>
            )}
          </p>
        </div>
        <pre
          className={`overflow-x-auto rounded-md bg-surface-2 p-3 font-mono text-sm whitespace-pre-wrap ${
            isCompact ? "line-clamp-3" : ""
          }`}
        >
          {input}
        </pre>
        {sources.length === 0 ? null : (
          <div>
            <p className="text-sm font-medium">Read untrusted sources</p>
            <ul className="list-disc pl-5 text-sm text-muted">
              {sources.map((source) => (
                <li key={source}>{source}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-sm text-muted">
          {isExpired ? "This approval has expired." : `Expires ${expiresAt}`}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button disabled={isExpired} onClick={onReject}>
            Reject
          </Button>
          {onEdit === undefined ? null : (
            <Button disabled={isExpired} onClick={onEdit}>
              Edit
            </Button>
          )}
          <Button variant="primary" disabled={isExpired} onClick={onApprove}>
            Approve
          </Button>
        </div>
      </div>
    </section>
  );
}
