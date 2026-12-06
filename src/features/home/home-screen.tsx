"use client";
/**
 * Home (design 04, section 3; HOME-1): what matters today. Responsibility: load each section on its
 * own, so one failing source never blanks the others; refresh them all on pull to refresh, and the
 * approvals when the approvals sheet closes. Two columns on wide screens with the briefing across
 * both, one column in a fixed order on phones (design 06). Public: HomeScreen.
 */
import { useCallback, useEffect, useRef } from "react";
import { useToast } from "@/components/ui/toast";
import { fetchRunningWork } from "@/features/activity/api";
import { fetchPendingApprovals, sendDecision, type Decision } from "@/features/approvals/api";
import { fetchProjectOverview } from "@/features/projects/api";
import { useOverlays } from "@/features/shell/overlay-context";
import { useLoad } from "@/features/shell/use-load";
import { PullIndicator, usePullToRefresh } from "@/features/shell/use-pull-to-refresh";
import { useTasks } from "@/features/tasks/use-tasks";
import { fetchLatestBriefing } from "./briefing-api";
import { BriefingSection } from "./briefing-section";
import { SuggestionsSection } from "./later-sections";
import { fetchLatestNotifications, NotificationsSection } from "./notifications-section";
import { ApprovalsSection, ProjectHealthSection, RunningSection } from "./sections";
import { TodayTasksSection } from "./tasks-section";

const TODAY = { view: "today" } as const;

function useApprovals() {
  const toast = useToast();
  const { view, reload } = useLoad(fetchPendingApprovals);
  const decide = useCallback(
    async (id: string, decision: Decision) => {
      const isDone = await sendDecision(id, decision);
      toast(
        isDone
          ? { tone: "success", title: decision === "approved" ? "Approved" : "Rejected" }
          : { tone: "danger", title: "That request is no longer available" },
      );
      await reload();
    },
    [reload, toast],
  );
  // Decisions made in the approvals sheet show here once it closes.
  const { open, show } = useOverlays();
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open === "approvals") wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      void reload();
    }
  }, [open, reload]);
  return { view, reload, decide, viewAll: show("approvals") };
}

/** `today` is the owner's local date, computed by the page in their time zone. */
export function HomeScreen({ today }: { today: string }) {
  const { view: approvalsView, reload: reloadApprovals, decide, viewAll } = useApprovals();
  const { view: tasksView, actions: taskActions } = useTasks(TODAY);
  const running = useLoad(fetchRunningWork);
  const projects = useLoad(fetchProjectOverview);
  const notifications = useLoad(fetchLatestNotifications);
  const briefing = useLoad(fetchLatestBriefing);
  const { reload: reloadBriefing } = briefing;
  const { reload: reloadTasks } = taskActions;
  const { reload: reloadNotifications } = notifications;
  const { reload: reloadRunning } = running;
  const { reload: reloadProjects } = projects;
  const refreshAll = useCallback(() => {
    void reloadBriefing();
    void reloadApprovals();
    void reloadTasks();
    void reloadRunning();
    void reloadProjects();
    void reloadNotifications();
  }, [
    reloadBriefing,
    reloadApprovals,
    reloadTasks,
    reloadRunning,
    reloadProjects,
    reloadNotifications,
  ]);
  const pulled = usePullToRefresh(refreshAll);
  return (
    <>
      <PullIndicator height={pulled} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <BriefingSection
          view={briefing.view}
          onRetry={() => void reloadBriefing()}
          onChanged={reloadBriefing}
          today={today}
        />
        <ApprovalsSection
          view={approvalsView}
          onRetry={() => void reloadApprovals()}
          onDecide={(id, decision) => void decide(id, decision)}
          onViewAll={viewAll}
        />
        <TodayTasksSection view={tasksView} actions={taskActions} today={today} />
        <RunningSection view={running.view} onRetry={() => void reloadRunning()} />
        <SuggestionsSection />
        <ProjectHealthSection view={projects.view} onRetry={() => void reloadProjects()} />
        <NotificationsSection
          view={notifications.view}
          onRetry={() => void reloadNotifications()}
        />
      </div>
    </>
  );
}
