"use client";
/**
 * Project detail (design 04, section 8): header and the Overview, Milestones, Decisions, Risks,
 * Documents, Memory and Activity tabs over one loaded project. The open tab is kept in the address.
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import type { ProjectDetail } from "@/contracts/projects";
import { LoadView } from "@/features/shell/load-view";
import { ProjectTasksTab } from "@/features/tasks/project-tasks-tab";
import { ActivityList } from "./activity-list";
import { DecisionsTab } from "./decisions-tab";
import { DocumentsTab } from "./documents-tab";
import { MemoryTab } from "./memory-tab";
import { MilestonesTab } from "./milestones-tab";
import { OverviewTab } from "./overview-tab";
import { ProjectHeader } from "./project-header";
import { RisksTab } from "./risks-tab";
import { TabSection } from "./item-list";
import { useProject, type ProjectActions } from "./use-project";
import { BackLink } from "@/components/ui/back-link";

// Loaded on first open so its code stays out of the route's first load (ADR-068).
const StatusReportSheet = dynamic(
  () => import("./status-report-sheet").then((module) => module.StatusReportSheet),
  { ssr: false },
);

type Tab =
  "overview" | "milestones" | "tasks" | "decisions" | "risks" | "documents" | "memory" | "activity";

const TABS: { value: Tab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "milestones", label: "Milestones" },
  { value: "tasks", label: "Tasks" },
  { value: "decisions", label: "Decisions" },
  { value: "risks", label: "Risks" },
  { value: "documents", label: "Documents" },
  { value: "memory", label: "Memory" },
  { value: "activity", label: "Activity" },
];

function TabPanel(props: {
  tab: Tab;
  detail: ProjectDetail;
  actions: ProjectActions;
  /** Changes when a report is saved, so the Documents tab loads again. */
  documentsKey: number;
}) {
  const { tab, detail, actions, documentsKey } = props;
  const { milestones, decisions, risks, activity } = detail;
  switch (tab) {
    case "overview":
      return <OverviewTab detail={detail} />;
    case "milestones":
      return <MilestonesTab milestones={milestones} actions={actions} />;
    case "tasks":
      return <ProjectTasksTab projectId={detail.project.id} />;
    case "decisions":
      return <DecisionsTab decisions={decisions} actions={actions} />;
    case "risks":
      return <RisksTab risks={risks} actions={actions} />;
    case "documents":
      return <DocumentsTab key={documentsKey} projectId={detail.project.id} />;
    case "memory":
      return <MemoryTab projectId={detail.project.id} />;
    case "activity":
      return (
        <TabSection title="Activity" action={null}>
          <ActivityList items={activity} label="Project activity" />
        </TabSection>
      );
    default: {
      const unreachable: never = tab;
      return unreachable;
    }
  }
}

function NotFound() {
  return (
    <EmptyState
      title="This project does not exist"
      description="It may have been deleted."
      action={
        <Link href="/projects" className="font-medium underline">
          All projects
        </Link>
      }
    />
  );
}

/** A 404 means the project is gone or was never the owner's; there is nothing to retry. */
function isMissing(view: ReturnType<typeof useProject>["view"]): boolean {
  if (view.kind !== "failed") return false;
  const { failure } = view;
  return failure.status === 404;
}

export function ProjectScreen(props: { projectId: string; initial: ProjectDetail | undefined }) {
  const { projectId, initial } = props;
  const router = useRouter();
  const { view, reload, actions } = useProject(projectId, initial);
  const searchParams = useSearchParams();
  const tab = TABS.find(({ value }) => value === searchParams.get("tab"))?.value ?? "overview";
  // The tab lives in the address, so a report's source chip can open the record's tab.
  const setTab = (next: Tab) => {
    router.replace(`/projects/${projectId}?tab=${next}`, { scroll: false });
  };
  const [isReporting, setReporting] = useState(false);
  // The sheet mounts on first open and then stays, so closing it keeps its exit behaviour.
  const [hasReported, setHasReported] = useState(false);
  const [documentsKey, setDocumentsKey] = useState(0);
  // Following a source chip changes the tab; the report then gives way to the record.
  const [shownTab, setShownTab] = useState(tab);
  if (tab !== shownTab) {
    setShownTab(tab);
    setReporting(false);
  }
  if (isMissing(view)) return <NotFound />;
  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6">
      <BackLink href="/projects" label="Projects" />
      <LoadView view={view} what="the project" onRetry={() => void reload()}>
        {(detail) => (
          <>
            <ProjectHeader
              project={detail.project}
              actions={actions}
              onDeleted={() => {
                router.push("/projects");
              }}
              extra={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setReporting(true);
                    setHasReported(true);
                  }}
                >
                  Status report
                </Button>
              }
            />
            <Tabs label="Project sections" options={TABS} value={tab} onChange={setTab} />
            <div role="tabpanel" aria-label={TABS.find(({ value }) => value === tab)?.label}>
              <TabPanel tab={tab} detail={detail} actions={actions} documentsKey={documentsKey} />
            </div>
          </>
        )}
      </LoadView>
      {hasReported ? (
        <StatusReportSheet
          projectId={projectId}
          open={isReporting}
          onClose={() => {
            setReporting(false);
          }}
          onSaved={() => {
            setDocumentsKey((key) => key + 1);
          }}
        />
      ) : null}
    </div>
  );
}
