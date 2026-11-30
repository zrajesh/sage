"use client";
/**
 * Tasks toolbar (design 04, section 6): project and priority filters, grouping, Select (bulk bar)
 * and the List / Board toggle (board on wider screens only, design 06). Public: Toolbar,
 * type PriorityFilter, type Layout.
 */
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import { Select } from "@/components/ui/field";
import type { ProjectItem } from "@/contracts/projects";
import type { TaskItem } from "@/contracts/tasks";
import type { GroupBy } from "./group";

export type PriorityFilter = TaskItem["priority"] | "any";
const PRIORITY_FILTERS: { value: PriorityFilter; label: string }[] = [
  { value: "any", label: "Any priority" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];
const GROUPINGS: { value: GroupBy; label: string }[] = [
  { value: "due", label: "Group by due date" },
  { value: "project", label: "Group by project" },
];
export type Layout = "list" | "board";
const LAYOUTS: { value: Layout; label: string }[] = [
  { value: "list", label: "List" },
  { value: "board", label: "Board" },
];

export function Toolbar(props: {
  projects: readonly ProjectItem[];
  filters: { projectId: string; priority: PriorityFilter; groupBy: GroupBy; layout: Layout };
  onProject: (id: string) => void;
  onPriority: (priority: PriorityFilter) => void;
  onGroupBy: (groupBy: GroupBy) => void;
  onLayout: (layout: Layout) => void;
  /** Starts selecting rows for the bulk bar; list layout only. */
  onSelect: () => void;
}) {
  const { projects, filters, onProject, onPriority, onGroupBy, onLayout, onSelect } = props;
  const { projectId, priority, groupBy, layout } = filters;
  const projectOptions = [
    { value: "", label: "All projects" },
    ...projects.map(({ id, name }) => ({ value: id, label: name })),
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        id="task-project-filter"
        aria-label="Filter by project"
        className="max-w-[220px]"
        value={projectId}
        options={projectOptions}
        onChange={onProject}
      />
      <Select
        id="task-priority-filter"
        aria-label="Filter by priority"
        value={priority}
        options={PRIORITY_FILTERS}
        onChange={onPriority}
      />
      {layout === "list" ? (
        <Select
          id="task-grouping"
          aria-label="Group tasks"
          value={groupBy}
          options={GROUPINGS}
          onChange={onGroupBy}
        />
      ) : null}
      {layout === "list" ? (
        <Button variant="ghost" size="sm" onClick={onSelect}>
          Select
        </Button>
      ) : null}
      {/* Phones keep the list: the view tabs already split tasks by status (design 06). */}
      <div className="ml-auto hidden md:block">
        <SegmentedControl label="Layout" options={LAYOUTS} value={layout} onChange={onLayout} />
      </div>
    </div>
  );
}
