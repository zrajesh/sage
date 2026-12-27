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
import { Icon } from "./icon";
import { useMediaQuery } from "./use-media-query";
import {
  BOTTOM_NAV,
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

/** The `sm` breakpoint (40rem), where the sidebar shows (design 03 section 4). */
const SIDEBAR_QUERY = "(min-width: 40rem)";

function NavLink({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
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
          <Icon name={icon} />
          <span className={collapsed ? "sr-only" : ""}>{label}</span>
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
};

export function Sidebar({ collapsed, onCollapse, onNewChat, footer }: SidebarProps) {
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
          <NavLink key={item.href} item={item} collapsed={collapsed} />
        ))}
      </nav>
      {isShown && !collapsed ? <SidebarChats /> : null}
      <nav aria-label="Secondary" className="mt-auto flex flex-col gap-0.5">
        {FOOTER_NAV.map((item) => (
          <NavLink key={item.href} item={item} collapsed={collapsed} />
        ))}
        {footer}
      </nav>
    </aside>
  );
}

type TopBarProps = {
  onSearch: () => void;
  onCapture: () => void;
  onApprovals: () => void;
  onNotifications: () => void;
  hasUnread: boolean;
};

export function TopBar(props: TopBarProps) {
  const { onSearch, onCapture, onApprovals, onNotifications, hasUnread } = props;
  const title = titleFor(usePathname());
  return (
    <header className="sticky top-0 z-10 flex h-topbar items-center gap-2 border-b border-border bg-bg/90 px-4 backdrop-blur sm:h-12 sm:px-6">
      <p className="min-w-0 flex-1 truncate text-base font-semibold sm:flex-none sm:text-sm sm:font-medium sm:text-muted">
        {title}
      </p>
      <button
        type="button"
        onClick={onSearch}
        className={`hidden h-8 flex-1 coarse:h-tap items-center justify-between rounded-md border border-border-strong bg-surface px-3 text-sm text-muted sm:mx-auto sm:flex sm:max-w-md ${FOCUS}`}
      >
        <span>Search or ask…</span>
        <Kbd>⌘ K</Kbd>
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
      <Button variant="ghost" size="icon" aria-label="Approvals" onClick={onApprovals}>
        <Icon name="check" />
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
    </header>
  );
}

type BottomBarProps = { onCapture: () => void; onMore: () => void };

export function BottomBar({ onCapture, onMore }: BottomBarProps) {
  const pathname = usePathname();
  const tab =
    "flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-md text-xs";
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 flex items-center border-t border-border bg-surface px-2 pb-[env(safe-area-inset-bottom)] keyboard:hidden sm:hidden"
    >
      {BOTTOM_NAV.map(({ href, label, icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`${tab} ${FOCUS} ${active ? "text-accent" : "text-muted"}`}
          >
            <Icon name={icon} size={22} />
            {label}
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
