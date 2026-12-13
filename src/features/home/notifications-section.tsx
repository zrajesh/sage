/**
 * Home notifications card (design 04 section 3): the latest five inbox items with their why-sent
 * line, each linking to what it is about, and "Open inbox". Public: NotificationsSection,
 * fetchLatestNotifications.
 */
import Link from "next/link";
import type { NotificationList } from "@/contracts/notifications";
import { fetchNotifications } from "@/features/notifications/api";
import { LoadView as LoadViewBlock } from "@/features/shell/load-view";
import type { LoadView } from "@/features/shell/use-load";
import { CardLink, HomeCard } from "./home-card";
import { CardEmpty } from "./sections";

const SHOWN = 5;

export const fetchLatestNotifications = () => fetchNotifications({ isUnreadOnly: false });

export function NotificationsSection(props: {
  view: LoadView<NotificationList>;
  onRetry: () => void;
}) {
  const { view, onRetry } = props;
  return (
    // The toast area is already the "Notifications" landmark.
    <HomeCard
      id="notifications"
      title="Notifications"
      regionLabel="Latest notifications"
      view={view}
      actions={<CardLink href="/notifications">Open inbox</CardLink>}
    >
      <LoadViewBlock view={view} what="notifications" onRetry={onRetry}>
        {({ items }) =>
          items.length === 0 ? (
            <CardEmpty>No notifications. You are all caught up.</CardEmpty>
          ) : (
            <ul aria-label="Latest notifications" className="flex flex-col gap-2">
              {items.slice(0, SHOWN).map(({ id, title, reason, link, status }) => (
                <li key={id} className="flex flex-col">
                  <Link
                    href={link ?? "/notifications"}
                    className={`text-sm break-words hover:underline coarse:flex coarse:min-h-tap coarse:items-center ${status === "unread" ? "font-semibold" : ""}`}
                  >
                    {title}
                  </Link>
                  <span className="text-sm text-muted">{reason}</span>
                </li>
              ))}
            </ul>
          )
        }
      </LoadViewBlock>
    </HomeCard>
  );
}
