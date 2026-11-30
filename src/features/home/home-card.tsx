/**
 * Home card frame (design 04, section 3). Responsibility: the card around each Home section, with
 * its heading, the refresh spinner and the card's actions. On phones the heading sticks under the
 * top bar while its section scrolls (design 06, Home). Public: HomeCard, CardLink.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { RefreshIndicator } from "@/features/shell/load-view";
import type { LoadView } from "@/features/shell/use-load";

export function HomeCard<T>(props: {
  id: string;
  title: string;
  /** The section's data, for the refresh spinner; omitted for sections without data yet. */
  view?: LoadView<T>;
  actions?: ReactNode;
  isWide?: boolean;
  /** A region name that differs from the title, where the title is already a landmark's name. */
  regionLabel?: string;
  children: ReactNode;
}) {
  const { id, title, view, actions, isWide = false, regionLabel, children } = props;
  const headingId = `home-${id}`;
  return (
    <section
      {...(regionLabel === undefined
        ? { "aria-labelledby": headingId }
        : { "aria-label": regionLabel })}
      className={`flex min-w-0 flex-col rounded-md border border-border bg-surface ${
        isWide ? "xl:col-span-2" : ""
      }`}
    >
      <header className="flex min-h-12 items-center justify-between gap-3 rounded-t-md border-b border-border bg-surface px-4 py-2 max-lg:sticky max-lg:top-[52px] max-lg:z-[5]">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id={headingId} className="text-base font-semibold">
            {title}
          </h2>
          {view === undefined ? null : <RefreshIndicator view={view} />}
        </div>
        {actions === undefined ? null : (
          <div className="flex shrink-0 items-center gap-3">{actions}</div>
        )}
      </header>
      <div className="flex flex-1 flex-col p-4">{children}</div>
    </section>
  );
}

/** The `link` button variant as navigation (design 02): "Open tasks", "All projects". */
export function CardLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center rounded-sm text-sm font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-[44px]"
    >
      {children}
    </Link>
  );
}
