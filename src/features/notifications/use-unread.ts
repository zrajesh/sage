"use client";
/**
 * Whether the owner has unread notifications, for the dot on the top bar bell (design 03).
 * Checked when the shell mounts, on each navigation and whenever an overlay closes (the sheet may
 * have read or dismissed some). A failed check keeps the last answer. Public: useHasUnread.
 */
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { fetchNotifications } from "./api";

export function useHasUnread(isOverlayOpen: boolean): boolean {
  const pathname = usePathname();
  const [hasUnread, setHasUnread] = useState(false);
  useEffect(() => {
    if (isOverlayOpen) return;
    let isCurrent = true;
    void fetchNotifications({ isUnreadOnly: true }).then((result) => {
      if (!isCurrent || result.kind !== "loaded") return;
      const { value } = result;
      setHasUnread(value.unreadCount > 0);
    });
    return () => {
      isCurrent = false;
    };
  }, [pathname, isOverlayOpen]);
  return hasUnread;
}
