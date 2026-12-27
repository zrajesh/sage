/**
 * Display surfaces (design 02, section 3 and 6). Responsibility: Card, EmptyState, Skeleton,
 * Banner, ErrorBlock, Kbd. Public: Card, EmptyState, Skeleton, Banner, ErrorBlock, Kbd.
 */
import type { ReactNode } from "react";
import type { BadgeTone } from "./badge";
import { Button } from "./button";

export function Card({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="rounded-md border border-border bg-surface p-4 sm:p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold break-words">{title}</h2>
          {description === undefined ? null : (
            <p className="text-sm break-words text-muted">{description}</p>
          )}
        </div>
        {actions}
      </header>
      {children === undefined ? null : <div className="mt-3">{children}</div>}
    </section>
  );
}

/**
 * An empty data surface. Its heading is a level 2 heading for a whole screen; inside a card or a
 * section that has its own level 2 heading, pass level 3 so the outline stays nested.
 */
export function EmptyState({
  title,
  description,
  action,
  level = 2,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <span
        aria-hidden="true"
        className="flex size-10 items-center justify-center rounded-full bg-surface-2 text-muted"
      >
        ○
      </span>
      <Heading className="text-base font-semibold">{title}</Heading>
      <p className="max-w-sm text-muted">{description}</p>
      {action}
    </div>
  );
}

export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-sm bg-surface-2 motion-reduce:animate-none ${className}`}
    />
  );
}

const BANNER_TONES: Partial<Record<BadgeTone, string>> = {
  info: "border-info bg-info-soft text-info-soft-fg",
  warning: "border-warning bg-warning-soft text-warning-soft-fg",
  danger: "border-danger bg-danger-soft text-danger-soft-fg",
};

export function Banner({
  tone = "info",
  children,
}: {
  tone?: "info" | "warning" | "danger";
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "info" ? "status" : "alert"}
      className={`rounded-md border px-3 py-2 text-sm ${BANNER_TONES[tone] ?? ""}`}
    >
      {children}
    </div>
  );
}

/**
 * Inline error (design 05): danger icon, plain cause, request ID the owner can copy into a report,
 * and Retry. Over content that is still shown, the message says it may be out of date (never hide
 * existing content behind an error).
 */
export function ErrorBlock({
  message,
  requestId,
  onRetry,
  tone = "danger",
  isRetrying = false,
}: {
  message: string;
  requestId: string | null;
  onRetry: () => void;
  tone?: "danger" | "warning";
  /** True while the retry runs: Retry shows a spinner and cannot be pressed again. */
  isRetrying?: boolean;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md border px-3 py-2 text-sm ${BANNER_TONES[tone] ?? ""}`}
    >
      <svg
        aria-hidden="true"
        width={16}
        height={16}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mt-0.5 shrink-0"
      >
        <path d="M12 3l10 18H2zM12 10v5M12 18h.01" />
      </svg>
      <div className="min-w-0 flex-1">
        <p>{message}</p>
        {requestId === null ? null : (
          <p className="mt-0.5 text-xs">
            Request ID <code className="select-all break-all font-mono">{requestId}</code>
          </p>
        )}
      </div>
      <Button size="sm" variant="secondary" loading={isRetrying} onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-sm border border-border bg-surface-2 px-1 font-mono text-xs whitespace-nowrap text-muted">
      {children}
    </kbd>
  );
}
