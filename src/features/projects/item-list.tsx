/**
 * Shared pieces of the project tabs: a section header with its primary action, and the empty
 * line each tab shows before it has records.
 */
import type { ReactNode } from "react";

export function TabSection(props: { title: string; action: ReactNode; children: ReactNode }) {
  const { title, action, children } = props;
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function NoneYet({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed border-border p-4 text-muted">{children}</p>;
}
