"use client";
/**
 * App shell (design 03). Responsibility: arrange chrome and own overlay state.
 * Public: AppShell. Sidebar on wide screens, bottom bar and "More" sheet on phones.
 */
import { createConversation } from "@/features/chat/start";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Sheet } from "@/components/ui/dialog";
import { Banner } from "@/components/ui/surface";
import { ToastProvider } from "@/components/ui/toast";
import type { AttentionCounts } from "@/contracts/attention";
import { BottomBar, NavBadge, Sidebar, TopBar } from "./chrome";
import { Icon } from "./icon";
import { MORE_NAV } from "./nav-config";
import dynamic from "next/dynamic";
import { OverlayProvider, type OverlayName } from "./overlay-context";
import { CommandPalette } from "./palette";
import { CaptureOwnerProvider, useCaptureOwner } from "@/features/capture/owner";
import { useCaptureSync } from "@/features/capture/sync";
import {
  ApprovalsSheet,
  NotificationsSheet,
  QuickCapture,
  ReauthDialog,
  ShortcutHelp,
} from "./overlays";
import { signOut } from "./sign-out";
import { useAttention } from "./use-attention";
import { useShortcuts } from "./use-shortcuts";
import { useIsOnline, useServiceWorker } from "./use-installable";
import { useTheme } from "./use-theme";
import { useKeyboardInset } from "./keyboard-inset";

// Loaded on first open so its code stays out of every route's first load (ADR-068).
const EngineeringDialog = dynamic(
  () =>
    import("@/features/engineering/engineering-dialog").then((module) => module.EngineeringDialog),
  { ssr: false },
);

const ResearchStartDialog = dynamic(
  () => import("@/features/research/start-dialog").then((module) => module.ResearchStartDialog),
  { ssr: false },
);

const ShoppingStartDialog = dynamic(
  () => import("@/features/shopping/start-dialog").then((module) => module.ShoppingStartDialog),
  { ssr: false },
);

const THEME_LABEL = {
  system: "Theme: system",
  light: "Theme: light",
  dark: "Theme: dark",
} as const;

function MoreSheet({
  open,
  onClose,
  onTheme,
  onNotifications,
  themeLabel,
  counts,
}: {
  counts: AttentionCounts;
  open: boolean;
  onClose: () => void;
  onTheme: () => void;
  onNotifications: () => void;
  themeLabel: string;
}) {
  const row =
    "flex min-h-12 w-full items-center gap-3 rounded-md px-2 text-left hover:bg-surface-2";
  return (
    <Sheet open={open} onClose={onClose} title="More">
      <nav aria-label="More destinations" className="flex flex-col">
        {MORE_NAV.map((item) => {
          const { href, icon, label } = item;
          return (
            <Link key={href} href={href} onClick={onClose} className={row}>
              <Icon name={icon} />
              {label}
              <NavBadge item={item} counts={counts} place="row" />
            </Link>
          );
        })}
        <button type="button" onClick={onNotifications} className={row}>
          <Icon name="bell" />
          Notifications
        </button>
        <button type="button" onClick={onTheme} className={row}>
          <Icon name="sun" />
          {themeLabel}
        </button>
        <button type="button" onClick={() => void signOut()} className={row}>
          <Icon name="signout" />
          Sign out
        </button>
      </nav>
    </Sheet>
  );
}

function SidebarFooter(props: { collapsed: boolean; label: string; onTheme: () => void }) {
  const { collapsed, label, onTheme } = props;
  const row = "flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-surface-2 coarse:h-tap";
  const text = collapsed ? "sr-only" : "";
  return (
    <>
      <button type="button" onClick={onTheme} title={label} className={row}>
        <Icon name="sun" />
        <span className={text}>{label}</span>
      </button>
      <button type="button" onClick={() => void signOut()} className={row}>
        <Icon name="signout" />
        <span className={text}>Sign out</span>
      </button>
    </>
  );
}

type ShellOverlaysProps = {
  open: OverlayName | undefined;
  hide: (name: OverlayName) => () => void;
  show: (name: OverlayName) => () => void;
  repository: string | undefined;
  theme: { label: string; cycle: () => void };
  counts: AttentionCounts;
};

function ShellOverlays(props: ShellOverlaysProps) {
  const { open, hide, show, repository, theme, counts } = props;
  const { label, cycle } = theme;
  return (
    <>
      <CommandPalette
        open={open === "palette"}
        onClose={hide("palette")}
        onCapture={show("capture")}
        onResearch={show("research")}
        onShopping={show("shopping")}
        onEngineering={show("engineering")}
        onTheme={cycle}
      />
      {open === "research" || open === "watch-topic" ? (
        // Mounted only while open, so each opening starts from a fresh form (F11).
        <ResearchStartDialog open monitorWeekly={open === "watch-topic"} onClose={hide(open)} />
      ) : null}
      {open === "shopping" ? <ShoppingStartDialog open onClose={hide("shopping")} /> : null}
      {open === "engineering" ? (
        <EngineeringDialog open repository={repository} onClose={hide("engineering")} />
      ) : null}
      <QuickCapture open={open === "capture"} onClose={hide("capture")} />
      <ShortcutHelp open={open === "help"} onClose={hide("help")} />
      <ApprovalsSheet open={open === "approvals"} onClose={hide("approvals")} />
      <NotificationsSheet open={open === "notifications"} onClose={hide("notifications")} />
      <ReauthDialog />
      <MoreSheet
        open={open === "more"}
        onClose={hide("more")}
        onTheme={cycle}
        onNotifications={show("notifications")}
        themeLabel={label}
        counts={counts}
      />
    </>
  );
}

function useOverlayState() {
  const [open, setOpen] = useState<OverlayName | undefined>(undefined);
  /** The repository "Ask about code" opens on, when a repository row opened it. */
  const [repository, setRepository] = useState<string | undefined>(undefined);
  const show = useCallback(
    (name: OverlayName) => () => {
      setRepository(undefined);
      setOpen(name);
    },
    [],
  );
  const askAboutCode = useCallback(
    (fullName: string) => () => {
      setRepository(fullName);
      setOpen("engineering");
    },
    [],
  );
  // A dialog's native close event arrives after the click that opened the next overlay, so each
  // overlay closes only itself (the palette's "Start research" must not close the new dialog).
  const hide = useCallback(
    (name: OverlayName) => () => {
      setOpen((current) => (current === name ? undefined : current));
    },
    [],
  );
  return { open, show, hide, askAboutCode, repository };
}

/** Phones capture full screen; offline the page cannot load, so the overlay is used instead. */
function usePhoneCapture(isOnline: boolean, openOverlay: () => void): () => void {
  const router = useRouter();
  return isOnline
    ? () => {
        router.push("/capture");
      }
    : openOverlay;
}

function ShellFrame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { theme, cycle } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const { open, show, hide, askAboutCode, repository } = useOverlayState();
  const counts = useAttention(open !== undefined);
  const isOnline = useIsOnline();
  useServiceWorker();
  useCaptureSync(useCaptureOwner());
  const phoneCapture = usePhoneCapture(isOnline, show("capture"));
  const toggleSidebar = useCallback(() => {
    setCollapsed((value) => !value);
  }, []);
  const actions = useMemo(
    () => ({
      palette: show("palette"),
      capture: show("capture"),
      help: show("help"),
      collapse: toggleSidebar,
    }),
    [show, toggleSidebar],
  );
  useShortcuts(actions);
  const overlays = useMemo(() => ({ open, show, askAboutCode }), [open, show, askAboutCode]);
  const newChat = () => {
    void createConversation().then((id) => {
      router.push(id === undefined ? "/chat" : `/chat/${id}`);
    });
  };
  return (
    <ToastProvider>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-surface focus:p-2"
      >
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <Sidebar
          collapsed={collapsed}
          onCollapse={toggleSidebar}
          onNewChat={newChat}
          counts={counts}
          footer={
            <SidebarFooter collapsed={collapsed} label={THEME_LABEL[theme]} onTheme={cycle} />
          }
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            onSearch={show("palette")}
            onCapture={show("capture")}
            onApprovals={show("approvals")}
            onNotifications={show("notifications")}
            counts={counts}
            isOverlayOpen={open !== undefined}
          />
          <main
            id="main"
            className="flex flex-1 flex-col gap-4 px-4 py-4 pb-24 sm:px-8 sm:py-8 sm:pb-8"
          >
            {isOnline ? null : (
              <Banner tone="warning">You're offline. Changes will sync when you reconnect.</Banner>
            )}
            <OverlayProvider value={overlays}>{children}</OverlayProvider>
          </main>
        </div>
      </div>
      <BottomBar onCapture={phoneCapture} onMore={show("more")} counts={counts} />
      <ShellOverlays
        open={open}
        hide={hide}
        show={show}
        repository={repository}
        theme={{ label: THEME_LABEL[theme], cycle }}
        counts={counts}
      />
    </ToastProvider>
  );
}

/** The signed-in shell for this owner: captures kept on this device are theirs alone. */
export function AppShell({ ownerId, children }: { ownerId: string; children: ReactNode }) {
  useKeyboardInset();
  return (
    <CaptureOwnerProvider ownerId={ownerId}>
      <ShellFrame>{children}</ShellFrame>
    </CaptureOwnerProvider>
  );
}
