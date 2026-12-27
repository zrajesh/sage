"use client";
/**
 * The shell's badge counts (design 03 sections 2 and 3, ADR-182): tasks due today, memories to
 * review, recent failed runs, pending approvals and whether notifications are unread. Read when
 * the shell mounts, on each navigation and whenever an overlay closes (the sheets may have
 * decided an approval or read a notification). A failed read keeps the last counts.
 * Public: useAttention, NO_ATTENTION.
 */
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { attentionCountsSchema, type AttentionCounts } from "@/contracts/attention";
import { loadJson } from "./load-result";

export const NO_ATTENTION: AttentionCounts = {
  tasksDueToday: 0,
  memoriesToReview: 0,
  failedRuns: 0,
  pendingApprovals: 0,
  unreadNotifications: 0,
};

export function useAttention(isOverlayOpen: boolean): AttentionCounts {
  const pathname = usePathname();
  const [counts, setCounts] = useState(NO_ATTENTION);
  useEffect(() => {
    if (isOverlayOpen) return;
    let isCurrent = true;
    void loadJson("/api/v1/attention", attentionCountsSchema).then((result) => {
      if (isCurrent && result.kind === "loaded") {
        const { value } = result;
        setCounts(value);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [pathname, isOverlayOpen]);
  return counts;
}
