/**
 * Display surfaces (design 02, section 3 and 6). Responsibility: Card, EmptyState, Skeleton,
 * Banner, Kbd. Public: Card, EmptyState, Skeleton, Banner, Kbd.
 */
import type { ReactNode } from "react";
import type { BadgeTone } from "./badge";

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
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          {description === undefined ? null : <p className="text-sm text-muted">{description}</p>}
        </div>
        {actions}
      </header>
      {children === undefined ? null : <div className="mt-3">{children}</div>}
    </section>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <span
        aria-hidden="true"
        className="flex size-10 items-center justify-center rounded-full bg-surface-2 text-muted"
      >
        ○
      </span>
      <h2 className="text-base font-semibold">{title}</h2>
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

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-sm border border-border bg-surface-2 px-1 font-mono text-xs text-muted">
      {children}
    </kbd>
  );
}
