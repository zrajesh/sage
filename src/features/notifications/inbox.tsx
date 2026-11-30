"use client";
/**
 * Notification inbox for the sheet and the full page (design 03 section 5, design 04 section 20):
 * tabs All / Unread, "Mark all as read", and the items. Open marks the item read, Dismiss (or a swipe
 * on phones) hides it with Undo in the toast, and "Mute this type" stops new ones of its type (rules can undo it). The page adds filters.
 * Public: NotificationInbox.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import {
  NOTIFICATION_TYPES,
  type NotificationItem,
  type NotificationList,
} from "@/contracts/notifications";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { PullIndicator, usePullToRefresh } from "@/features/shell/use-pull-to-refresh";
import { actOn, fetchNotifications, markAllRead, saveRule, type InboxFilter } from "./api";
import { NotificationRow } from "./notification-item";

type Tab = "all" | "unread";
const TABS = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
] as const;

type Props = {
  filter?: Omit<InboxFilter, "isUnreadOnly">;
  /** Called after Open, so the sheet can close as it navigates. */
  onNavigate?: () => void;
  /** On the full page, pulling down at the top refreshes (design 06); never inside the sheet. */
  hasPullToRefresh?: boolean;
};

function PullToRefresh({ onRefresh }: { onRefresh: () => void }) {
  return <PullIndicator height={usePullToRefresh(onRefresh)} />;
}

function withoutItem(id: string) {
  return (list: NotificationList): NotificationList => {
    const { items, unreadCount } = list;
    const removed = items.find((item) => item.id === id);
    return {
      items: items.filter((item) => item.id !== id),
      unreadCount: removed?.status === "unread" ? unreadCount - 1 : unreadCount,
    };
  };
}

export function NotificationInbox({ filter, onNavigate, hasPullToRefresh = false }: Props) {
  const [tab, setTab] = useState<Tab>("all");
  const { type, priority } = filter ?? {};
  const load = useCallback(
    () => fetchNotifications({ isUnreadOnly: tab === "unread", type, priority }),
    [tab, type, priority],
  );
  const { view, reload, update } = useLoad(load);
  const toast = useToast();

  const open = (item: NotificationItem) => {
    void actOn(item.id, "read");
    onNavigate?.();
  };
  const restore = async (item: NotificationItem) => {
    if (!(await actOn(item.id, "restore"))) {
      toast({ tone: "danger", title: "Could not bring it back. Try again." });
    }
    await reload();
  };
  const dismiss = async (item: NotificationItem) => {
    update(withoutItem(item.id));
    if (!(await actOn(item.id, "dismiss"))) {
      toast({ tone: "danger", title: "Could not dismiss. Try again." });
      await reload();
      return;
    }
    toast({
      title: "Notification dismissed",
      action: { label: "Undo", run: () => void restore(item) },
    });
  };
  const mute = async (item: NotificationItem) => {
    const { label } = NOTIFICATION_TYPES[item.type];
    const isMuted = await saveRule(item.type, { isMuted: true });
    toast({
      tone: isMuted ? "success" : "danger",
      title: isMuted ? `Muted: ${label}` : "Could not mute. Try again.",
    });
  };
  const readAll = async () => {
    const isDone = await markAllRead();
    if (!isDone) toast({ tone: "danger", title: "Could not mark as read. Try again." });
    await reload();
  };

  return (
    <div className="flex flex-col gap-3">
      {hasPullToRefresh ? <PullToRefresh onRefresh={() => void reload()} /> : null}
      <div className="flex items-end justify-between gap-3">
        <Tabs label="Show" options={TABS} value={tab} onChange={setTab} />
        <Button variant="ghost" size="sm" onClick={() => void readAll()}>
          Mark all as read
        </Button>
      </div>
      <LoadView view={view} what="notifications" onRetry={() => void reload()}>
        {({ items }) =>
          items.length === 0 ? (
            <EmptyState
              title={tab === "unread" ? "Nothing unread" : "You're all caught up"}
              description="New notifications will appear here."
            />
          ) : (
            <ul aria-label="Notifications" className="flex flex-col">
              {items.map((item) => (
                <NotificationRow
                  key={item.id}
                  item={item}
                  onOpen={open}
                  onDismiss={(target) => void dismiss(target)}
                  onMute={(target) => void mute(target)}
                />
              ))}
            </ul>
          )
        }
      </LoadView>
    </div>
  );
}
