"use client";
/**
 * Notification item (design 02 section 3): priority dot with its name for screen readers, title,
 * why-sent line, time, and Open, Dismiss, Mute this type. Unread items have a bold title. On touch
 * screens a sideways swipe either way dismisses too (design 06); the Dismiss button stays.
 * Public: NotificationRow.
 */
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { NotificationItem, NotificationPriority } from "@/contracts/notifications";
import { useSwipeAway } from "@/features/shell/use-swipe-away";

const DOT: Record<NotificationPriority, string> = {
  low: "bg-border-strong",
  normal: "bg-info",
  high: "bg-warning",
  urgent: "bg-danger",
};

const PRIORITY_LABEL: Record<NotificationPriority, string> = {
  low: "Low priority",
  normal: "Normal priority",
  high: "High priority",
  urgent: "Urgent",
};

function timeOf(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type Props = {
  item: NotificationItem;
  onOpen: (item: NotificationItem) => void;
  onDismiss: (item: NotificationItem) => void;
  onMute: (item: NotificationItem) => void;
};

function SwipeHint({ offset }: { offset: number }) {
  if (offset === 0) return null;
  return (
    <span
      aria-hidden="true"
      style={{ width: Math.abs(offset) }}
      className={`absolute inset-y-0 flex items-center overflow-hidden bg-surface-3 px-3 text-sm font-medium whitespace-nowrap ${
        offset > 0 ? "left-0" : "right-0 justify-end"
      }`}
    >
      Dismiss
    </span>
  );
}

export function NotificationRow({ item, onOpen, onDismiss, onMute }: Props) {
  const { priority, title, reason, link, status, createdAt } = item;
  const isUnread = status === "unread";
  const { offset, bind } = useSwipeAway(() => {
    onDismiss(item);
  });
  return (
    <li
      {...bind}
      className="relative touch-pan-y overflow-hidden border-b border-border last:border-b-0"
    >
      <SwipeHint offset={offset} />
      <div
        style={offset === 0 ? undefined : { transform: `translateX(${offset}px)` }}
        className="relative flex gap-3 bg-bg py-3"
      >
        <span className="mt-1.5 flex shrink-0 flex-col items-center">
          <span aria-hidden="true" className={`size-2 rounded-full ${DOT[priority]}`} />
          <span className="sr-only">{PRIORITY_LABEL[priority]}</span>
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className={`text-sm break-words ${isUnread ? "font-semibold" : "font-normal"}`}>
            {isUnread ? <span className="sr-only">Unread: </span> : null}
            {title}
          </p>
          <p className="text-sm text-muted">{reason}</p>
          <p className="text-xs text-muted">
            <time dateTime={createdAt}>{timeOf(createdAt)}</time>
          </p>
          <div className="-ml-2.5 flex flex-wrap gap-1">
            <Link
              href={link ?? "/notifications"}
              onClick={() => {
                onOpen(item);
              }}
              className="inline-flex h-7 items-center rounded-md px-2.5 text-sm font-medium text-accent hover:bg-surface-2 [@media(pointer:coarse)]:min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Open
            </Link>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onDismiss(item);
              }}
            >
              Dismiss
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onMute(item);
              }}
            >
              Mute this type
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}
