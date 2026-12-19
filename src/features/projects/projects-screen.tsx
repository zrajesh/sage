"use client";
/**
 * Projects (design 04, section 7): a filtered, sorted grid of project cards and the New project
 * dialog. A new project opens straight away.
 */
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { Tabs } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import type { ProjectItem } from "@/contracts/projects";
import { LoadView, RefreshIndicator } from "@/features/shell/load-view";
import { useInitialLoad } from "@/features/shell/use-load";
import { fetchProjects, type StatusFilter } from "./api";
import { NewProjectDialog } from "./new-project-dialog";
import { ProjectCard } from "./project-card";

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "completed", label: "Completed" },
  { value: "all", label: "All" },
];

type SortKey = "activity" | "target" | "priority" | "name";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "activity", label: "Recent activity" },
  { value: "target", label: "Target date" },
  { value: "priority", label: "Priority" },
  { value: "name", label: "Name" },
];

const PRIORITY_RANK: Record<ProjectItem["priority"], number> = { high: 0, medium: 1, low: 2 };

const COMPARE: Record<SortKey, (a: ProjectItem, b: ProjectItem) => number> = {
  activity: (a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt),
  // Projects without a target date go last.
  target: (a, b) => (a.targetDate ?? "9999").localeCompare(b.targetDate ?? "9999"),
  priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
  name: (a, b) => a.name.localeCompare(b.name),
};

function ProjectGrid(props: {
  items: readonly ProjectItem[];
  sort: SortKey;
  filter: StatusFilter;
  onCreate: () => void;
}) {
  const { items, sort, filter, onCreate } = props;
  const sorted = useMemo(() => [...items].sort(COMPARE[sort]), [items, sort]);
  if (sorted.length === 0 && (filter === "active" || filter === "all")) {
    return (
      <EmptyState
        title="Projects keep your work organised"
        description="Group goals, milestones, decisions and risks in one place."
        action={
          <Button variant="primary" onClick={onCreate}>
            Create a project
          </Button>
        }
      />
    );
  }
  if (sorted.length === 0) {
    const label = FILTERS.find(({ value }) => value === filter)?.label.toLowerCase() ?? "";
    return <EmptyState title={`No ${label} projects`} description="Try another filter." />;
  }
  return (
    <ul aria-label="Projects" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {sorted.map((project) => (
        <ProjectCard key={project.id} project={project} />
      ))}
    </ul>
  );
}

/** `initial` is the active projects the page loaded on the server, when that read worked. */
export function ProjectsScreen({ initial }: { initial: ProjectItem[] | undefined }) {
  const router = useRouter();
  const [filter, setFilter] = useState<StatusFilter>("active");
  const [sort, setSort] = useState<SortKey>("activity");
  const [isCreating, setCreating] = useState(false);
  const load = useCallback(() => fetchProjects(filter), [filter]);
  const { view, reload } = useInitialLoad(load, initial);
  const openCreate = () => {
    setCreating(true);
  };
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold">Projects</h1>
          <RefreshIndicator view={view} />
        </div>
        <Button variant="primary" size="sm" onClick={openCreate}>
          New project
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs label="Project status" options={FILTERS} value={filter} onChange={setFilter} />
        <Select
          id="project-sort"
          aria-label="Sort projects"
          value={sort}
          options={SORTS}
          onChange={setSort}
        />
      </div>
      <LoadView view={view} what="projects" onRetry={() => void reload()}>
        {(items) => <ProjectGrid items={items} sort={sort} filter={filter} onCreate={openCreate} />}
      </LoadView>
      <NewProjectDialog
        open={isCreating}
        onClose={() => {
          setCreating(false);
        }}
        onCreated={(id) => {
          router.push(`/projects/${id}`);
        }}
      />
    </div>
  );
}
