"use client";
/**
 * Tasks toolbar (design 04, section 6): project and priority filters, grouping, Select (bulk bar)
 * and the List / Board toggle (board on wider screens only, design 06: below `md` the list shows
 * whatever was chosen, and the board comes back when the screen is wide again). Filters are inline on wider
 * screens and in a sheet behind a "Filters" button on phones (design 06, section 5). Public: Toolbar,
 * useTaskFilters, type PriorityFilter, type Layout.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import { Sheet } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import { useMediaQuery, WIDE_QUERY } from "@/features/shell/use-media-query";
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

type ToolbarFilters = {
  projectId: string;
  priority: PriorityFilter;
  groupBy: GroupBy;
  layout: Layout;
};
type FilterHandlers = {
  onProject: (id: string) => void;
  onPriority: (priority: PriorityFilter) => void;
  onGroupBy: (groupBy: GroupBy) => void;
};

const projectOptionsOf = (projects: readonly ProjectItem[]) => [
  { value: "", label: "All projects" },
  ...projects.map(({ id, name }) => ({ value: id, label: name })),
];

/** How many filters narrow the list (grouping does not). */
const activeFilterCount = ({ projectId, priority }: ToolbarFilters) =>
  (projectId === "" ? 0 : 1) + (priority === "any" ? 0 : 1);

function FilterFields(props: {
  projects: readonly ProjectItem[];
  filters: ToolbarFilters;
  handlers: FilterHandlers;
}) {
  const { projects, filters, handlers } = props;
  const { projectId, priority, groupBy, layout } = filters;
  const { onProject, onPriority, onGroupBy } = handlers;
  const projectOptions = projectOptionsOf(projects);
  return (
    <>
      <Field id="task-sheet-project-filter" label="Project">
        <Select
          id="task-sheet-project-filter"
          value={projectId}
          options={projectOptions}
          onChange={onProject}
        />
      </Field>
      <Field id="task-sheet-priority-filter" label="Priority">
        <Select
          id="task-sheet-priority-filter"
          value={priority}
          options={PRIORITY_FILTERS}
          onChange={onPriority}
        />
      </Field>
      {layout === "list" ? (
        <Field id="task-sheet-grouping" label="Group by">
          <Select
            id="task-sheet-grouping"
            value={groupBy}
            options={GROUPINGS}
            onChange={onGroupBy}
          />
        </Field>
      ) : null}
    </>
  );
}

/** Phones (design 06): the filters sit in a sheet behind a "Filters" button with their count. */
function FilterSheet(props: {
  projects: readonly ProjectItem[];
  filters: ToolbarFilters;
  handlers: FilterHandlers;
}) {
  const { filters, handlers } = props;
  const { onProject, onPriority } = handlers;
  const [isOpen, setOpen] = useState(false);
  const count = activeFilterCount(filters);
  const close = () => {
    setOpen(false);
  };
  return (
    <div className="sm:hidden">
      <Button
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
        }}
      >
        {count === 0 ? "Filters" : `Filters (${count})`}
      </Button>
      <Sheet open={isOpen} onClose={close} title="Filter tasks">
        <div className="flex flex-col gap-4">
          <FilterFields {...props} />
          <div className="flex justify-between gap-2">
            <Button
              variant="ghost"
              disabled={count === 0}
              onClick={() => {
                onProject("");
                onPriority("any");
              }}
            >
              Clear filters
            </Button>
            <Button variant="primary" onClick={close}>
              Show tasks
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}

/** Wider screens: the filters inline in the toolbar. */
function InlineFilters(props: {
  projects: readonly ProjectItem[];
  filters: ToolbarFilters;
  handlers: FilterHandlers;
}) {
  const { projects, filters, handlers } = props;
  const { projectId, priority, groupBy, layout } = filters;
  const { onProject, onPriority, onGroupBy } = handlers;
  const projectOptions = projectOptionsOf(projects);
  return (
    // `contents` lets the selects wrap with the rest of the toolbar as one row.
    <div className="hidden sm:contents">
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
    </div>
  );
}

export function Toolbar(props: {
  projects: readonly ProjectItem[];
  filters: ToolbarFilters;
  handlers: FilterHandlers & {
    onLayout: (layout: Layout) => void;
    /** Starts selecting rows for the bulk bar; list layout only. */
    onSelect: () => void;
  };
}) {
  const { projects, filters, handlers } = props;
  const { onLayout, onSelect } = handlers;
  const { layout } = filters;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <InlineFilters projects={projects} filters={filters} handlers={handlers} />
      <FilterSheet projects={projects} filters={filters} handlers={handlers} />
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

/** Filters, grouping and layout of the Tasks screen. */
export function useTaskFilters() {
  const [projectId, setProjectId] = useState("");
  const [priority, setPriority] = useState<PriorityFilter>("any");
  const [groupBy, setGroupBy] = useState<GroupBy>("due");
  const [chosenLayout, setLayout] = useState<Layout>("list");
  const layout: Layout = useMediaQuery(WIDE_QUERY) ? chosenLayout : "list";
  const filters = {
    ...(projectId === "" ? {} : { projectId }),
    ...(priority === "any" ? {} : { priority }),
  };
  const clearFilters = useCallback(() => {
    setProjectId("");
    setPriority("any");
  }, []);
  return {
    state: { projectId, priority, groupBy, layout },
    set: { setProjectId, setPriority, setGroupBy, setLayout },
    filters,
    clearFilters,
  };
}
