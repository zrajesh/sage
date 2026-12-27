"use client";
/** Sidebar, top bar and bottom bar (design 03, sections 2 to 4). Presentational; state lives in AppShell. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/surface";
import { Tooltip } from "@/components/ui/tooltip";
import dynamic from "next/dynamic";
import type { AttentionCounts } from "@/contracts/attention";
import { Breadcrumb } from "./breadcrumb";
import { Icon } from "./icon";
import { useMediaQuery } from "./use-media-query";
import {
  BOTTOM_NAV,
  COUNT_WORDS,
  FOOTER_NAV,
  isActive,
  PRIMARY_NAV,
  titleFor,
  type NavItem,
} from "./nav-config";

const FOCUS = "focus-ring";

// Loaded on demand so the lists stay out of every route's first load (ADR-068, ADR-181).
const SidebarChats = dynamic(
  () => import("./sidebar-chats").then((module) => module.SidebarChats),
  { ssr: false },
);

// Counts arrive after the page loads, so the badge's code loads after it too (ADR-182).
const CountBadge = dynamic(() => import("./count-badge").then((module) => module.CountBadge), {
  ssr: false,
});

// The quota arrives after the page loads, so the ring's code loads after it too (ADR-183).
const QuotaRing = dynamic(() => import("./quota-ring").then((module) => module.QuotaRing), {
  ssr: false,
});

// Shown only while runs work, so its code loads only then (ADR-184).
const ActivityLine = dynamic(
  () => import("./activity-line").then((module) => module.ActivityLine),
  { ssr: false },
);

const CountWords = dynamic(() => import("./count-badge").then((module) => module.CountWords), {
  ssr: false,
});

/** The `sm` breakpoint (40rem), where the sidebar shows (design 03 section 4). */
const SIDEBAR_QUERY = "(min-width: 40rem)";

/** Failures read as danger; over an icon a count is accent so it stands out from the icon. */
function toneOf(isFailure: boolean, place: "row" | "corner" | "dot") {
  if (isFailure) return "danger";
  return place === "row" ? "neutral" : "accent";
}

/**
 * A destination's badge. Over an icon ("corner", or "dot" in the rail) it is silent and "words"
 * says the count after the destination's name.
 */
export function NavBadge(props: {
  item: NavItem;
  counts: AttentionCounts;
  place: "row" | "corner" | "dot" | "words";
}) {
  const { item, counts, place } = props;
  const { count } = item;
  if (count === undefined) return null;
  const value = counts[count];
  const words = COUNT_WORDS[count];
  if (place === "words") return <CountWords count={value} words={words} />;
  return (
    <CountBadge
      count={value}
      words={words}
      place={place}
      tone={toneOf(count === "failedRuns", place)}
      isSpoken={place === "row"}
    />
  );
}

type NavLinkProps = { item: NavItem; collapsed: boolean; counts: AttentionCounts };

function NavLink({ item, collapsed, counts }: NavLinkProps) {
  const { href, label, icon } = item;
  const active = isActive(usePathname(), href);
  return (
    <Tooltip text={label} side="right" isNameRepeat isEnabled={collapsed}>
      {() => (
        <Link
          href={href}
          aria-current={active ? "page" : undefined}
          className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm coarse:h-tap ${FOCUS} ${
            active
              ? "bg-accent-soft font-medium text-accent-soft-fg"
              : "text-text hover:bg-surface-2"
          }`}
        >
          <span className="relative flex">
            <Icon name={icon} />
            {collapsed ? <NavBadge item={item} counts={counts} place="dot" /> : null}
          </span>
          <span className={collapsed ? "sr-only" : ""}>{label}</span>
          <NavBadge item={item} counts={counts} place={collapsed ? "words" : "row"} />
        </Link>
      )}
    </Tooltip>
  );
}

type SidebarProps = {
  collapsed: boolean;
  onCollapse: () => void;
  onNewChat: () => void;
  footer: ReactNode;
  counts: AttentionCounts;
};

export function Sidebar(props: SidebarProps) {
  const { collapsed, onCollapse, onNewChat, footer, counts } = props;
  const isShown = useMediaQuery(SIDEBAR_QUERY);
  return (
    <aside
      aria-label="Sidebar"
      className={`sticky top-0 hidden h-dvh shrink-0 flex-col gap-3 overflow-y-auto border-r border-border bg-surface p-3 sm:flex ${collapsed ? "w-14" : "w-60"}`}
    >
      {/* The 56 px rail has no room for the logo and the button side by side: stack them. */}
      <div
        className={`flex items-center text-accent ${collapsed ? "flex-col gap-2" : "justify-between"}`}
      >
        <Link
          href="/"
          aria-label="Sage home"
          className={`flex items-center gap-2 rounded-md coarse:min-h-tap ${FOCUS}`}
        >
          <Logo size={22} />
          <span className={`text-base font-semibold text-text ${collapsed ? "sr-only" : ""}`}>
            Sage
          </span>
        </Link>
        <Tooltip text="Expand sidebar" side="right" isNameRepeat isEnabled={collapsed}>
          {() => (
            <Button
              variant="ghost"
              size="icon"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              onClick={onCollapse}
            >
              <Icon name="sidebar" />
            </Button>
          )}
        </Tooltip>
      </div>
      <Tooltip text="New chat" side="right" isNameRepeat isEnabled={collapsed}>
        {() => (
          <Button
            variant="primary"
            size={collapsed ? "icon" : "md"}
            onClick={onNewChat}
            aria-label="New chat"
            className="w-full justify-center"
          >
            <Icon name="plus" />
            <span className={collapsed ? "sr-only" : ""}>New chat</span>
          </Button>
        )}
      </Tooltip>
      <nav aria-label="Primary" className="flex flex-col gap-0.5">
        {PRIMARY_NAV.map((item) => (
          <NavLink key={item.href} item={item} collapsed={collapsed} counts={counts} />
        ))}
      </nav>
      {isShown && !collapsed ? <SidebarChats /> : null}
      <div className="mt-auto flex flex-col gap-0.5">
        <nav aria-label="Secondary" className="flex flex-col gap-0.5">
          {FOOTER_NAV.map((item) => (
            <NavLink key={item.href} item={item} collapsed={collapsed} counts={counts} />
          ))}
        </nav>
        {footer}
      </div>
    </aside>
  );
}

type TopBarProps = {
  onSearch: () => void;
  onCapture: () => void;
  onApprovals: () => void;
  onNotifications: () => void;
  counts: AttentionCounts;
  /** An open overlay may have spent quota; the ring reads again when it closes. */
  isOverlayOpen: boolean;
  /** The account menu, shown on phones (design 03 section 4); wide screens have it in the sidebar. */
  account: ReactNode;
};

export function TopBar(props: TopBarProps) {
  const { onSearch, onCapture, onApprovals, onNotifications, counts, isOverlayOpen, account } =
    props;
  // Phones show no quota in the top bar (design 03 section 4), so they never load or read it.
  const isWide = useMediaQuery(SIDEBAR_QUERY);
  const { unreadNotifications, pendingApprovals, workingRuns } = counts;
  const hasUnread = unreadNotifications > 0;
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-10 flex h-topbar items-center gap-2 border-b border-border bg-bg/90 px-4 backdrop-blur sm:h-12 sm:px-6">
      {/* Phones show the section's title alone (design 03 section 4). */}
      <p className="min-w-0 flex-1 truncate text-base font-semibold sm:hidden">
        {titleFor(pathname)}
      </p>
      <Breadcrumb pathname={pathname} />
      <button
        type="button"
        onClick={onSearch}
        className={`hidden h-8 min-w-0 flex-1 gap-2 coarse:h-tap items-center justify-between rounded-md border border-border-strong bg-surface px-3 text-sm text-muted sm:mx-auto sm:flex sm:max-w-md ${FOCUS}`}
      >
        {/* The field gives way first when the top bar fills (the activity button, 200% zoom). */}
        <span className="truncate">Search or ask…</span>
        {/* The hint goes first when the bar is narrow, so it never wraps inside the field. */}
        <span className="hidden shrink-0 lg:contents">
          <Kbd>⌘ K</Kbd>
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Search"
        className="sm:hidden"
        onClick={onSearch}
      >
        <Icon name="search" />
      </Button>
      {workingRuns > 0 ? <ActivityLine count={workingRuns} isWide={isWide} /> : null}
      {isWide ? <QuotaRing isOverlayOpen={isOverlayOpen} /> : null}
      <Button variant="ghost" size="icon" className="relative" onClick={onApprovals}>
        <Icon name="check" />
        <span className="sr-only">Approvals</span>
        <CountBadge count={pendingApprovals} words="waiting" place="corner" tone="accent" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={hasUnread ? "Notifications, unread" : "Notifications"}
        className="relative"
        onClick={onNotifications}
      >
        <Icon name="bell" />
        {hasUnread ? (
          <span
            aria-hidden="true"
            className="absolute top-1.5 right-1.5 size-2 rounded-full border border-bg bg-danger"
          />
        ) : null}
      </Button>
      <Button size="sm" className="max-sm:hidden" onClick={onCapture}>
        <Icon name="plus" size={14} />
        Capture
      </Button>
      <div className="flex sm:hidden">{account}</div>
    </header>
  );
}

type BottomBarProps = { onCapture: () => void; onMore: () => void; counts: AttentionCounts };

export function BottomBar({ onCapture, onMore, counts }: BottomBarProps) {
  const pathname = usePathname();
  const tab =
    "flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-md text-xs";
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 flex items-center border-t border-border bg-surface px-2 pb-[env(safe-area-inset-bottom)] keyboard:hidden sm:hidden"
    >
      {BOTTOM_NAV.map((item) => {
        const { href, label, icon } = item;
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`${tab} ${FOCUS} ${active ? "text-accent" : "text-muted"}`}
          >
            <span className="relative flex">
              <Icon name={icon} size={22} />
              <NavBadge item={item} counts={counts} place="corner" />
            </span>
            {label}
            <NavBadge item={item} counts={counts} place="words" />
          </Link>
        );
      })}
      <button
        type="button"
        aria-label="Capture"
        onClick={onCapture}
        className={`mx-2 -mt-4 flex size-[44px] items-center justify-center rounded-full bg-accent text-accent-fg shadow-2 ${FOCUS}`}
      >
        <Icon name="plus" size={22} />
      </button>
      <button type="button" onClick={onMore} className={`${tab} text-muted ${FOCUS}`}>
        <Icon name="more" size={22} />
        More
      </button>
    </nav>
  );
}
