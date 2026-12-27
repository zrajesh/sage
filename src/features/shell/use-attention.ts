"use client";
/**
 * The shell's badge counts (design 03 sections 2 and 3, ADR-182): tasks due today, memories to
 * review, recent failed runs, pending approvals, whether notifications are unread and how many
 * runs are working (the activity line, ADR-184). Read when the shell mounts, on each navigation,
 * whenever an overlay closes (the sheets may have decided an approval or read a notification),
 * when a chat message is saved (a reply run starts) and, while runs are working, every few
 * seconds so the line goes when they finish. A failed read keeps the last counts.
 * Public: useAttention, NO_ATTENTION, WORKING_POLL_MS.
 */
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { attentionCountsSchema, type AttentionCounts } from "@/contracts/attention";
import { CHATS_CHANGED_EVENT } from "./chats-changed";
import { loadJson } from "./load-result";
import { usePollWhile } from "./use-poll-while";

export const NO_ATTENTION: AttentionCounts = {
  tasksDueToday: 0,
  memoriesToReview: 0,
  failedRuns: 0,
  pendingApprovals: 0,
  unreadNotifications: 0,
  workingRuns: 0,
};

/** How often the counts are read again while a run is working. */
export const WORKING_POLL_MS = 4000;

export function useAttention(isOverlayOpen: boolean): AttentionCounts {
  const pathname = usePathname();
  const [counts, setCounts] = useState(NO_ATTENTION);
  const [reads, setReads] = useState(0);
  const readAgain = useCallback(() => {
    setReads((count) => count + 1);
  }, []);
  useEffect(() => {
    window.addEventListener(CHATS_CHANGED_EVENT, readAgain);
    return () => {
      window.removeEventListener(CHATS_CHANGED_EVENT, readAgain);
    };
  }, [readAgain]);
  usePollWhile(readAgain, counts.workingRuns > 0 && !isOverlayOpen, WORKING_POLL_MS);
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
  }, [pathname, isOverlayOpen, reads]);
  return counts;
}
