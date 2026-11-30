"use client";
/**
 * Tasks (design 04, section 6): view tabs, filters by project and priority, grouping by due date
 * or project, the grouped list with inline add, the New task dialog (`C`), and the task sheet.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/controls";
import { Select } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { ProjectItem } from "@/contracts/projects";
import type { CreateTaskBody, TaskItem, TaskView } from "@/contracts/tasks";
import { fetchProjects } from "@/features/projects/api";
import { LoadView, RefreshIndicator } from "@/features/shell/load-view";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import { groupTasks, type GroupBy } from "./group";
import { NewTaskDialog } from "./new-task-dialog";
import { TaskList } from "./task-list";
import { TaskSheet } from "./task-sheet";
import { useNewTaskKey } from "./use-new-task-key";
import { useTasks, type TaskActions } from "./use-tasks";

const VIEWS: { value: TaskView; label: string }[] = [
  { value: "inbox", label: "Inbox" },
  { value: "today", label: "Today" },
  { value: "upcoming", label: "Upcoming" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" },
];

const EMPTY: Record<TaskView, { title: string; description: string }> = {
  inbox: { title: "Inbox zero", description: "New tasks land here until you plan them." },
  today: { title: "Nothing due today", description: "Tasks due or started today show here." },
  upcoming: { title: "Nothing planned", description: "Planned and future tasks show here." },
  in_progress: { title: "Nothing in progress", description: "Tasks you have started show here." },
  completed: { title: "Completed tasks appear here", description: "Tick a task to complete it." },
};

type PriorityFilter = TaskItem["priority"] | "any";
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
const NO_PROJECTS: readonly ProjectItem[] = [];

function useProjectOptions() {
  const load = useCallback(() => fetchProjects("all"), []);
  const { view } = useLoad(load);
  return loadedValue(view) ?? NO_PROJECTS;
}

function Toolbar(props: {
  projects: readonly ProjectItem[];
  filters: { projectId: string; priority: PriorityFilter; groupBy: GroupBy };
  onProject: (id: string) => void;
  onPriority: (priority: PriorityFilter) => void;
  onGroupBy: (groupBy: GroupBy) => void;
}) {
  const { projects, filters, onProject, onPriority, onGroupBy } = props;
  const { projectId, priority, groupBy } = filters;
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
      <Select
        id="task-grouping"
        aria-label="Group tasks"
        value={groupBy}
        options={GROUPINGS}
        onChange={onGroupBy}
      />
    </div>
  );
}

/** Where a task made with New task starts, so it shows in the view the owner is on. */
function defaultsFor(view: TaskView, today: string | undefined): Partial<CreateTaskBody> {
  switch (view) {
    case "inbox":
      return { status: "inbox" };
    case "today":
      return today === undefined ? { status: "planned" } : { status: "planned", dueDate: today };
    case "upcoming":
      return { status: "planned" };
    case "in_progress":
      return { status: "in_progress" };
    case "completed":
      return {};
    default: {
      const unknown: never = view;
      return unknown;
    }
  }
}

function TaskResults(props: {
  items: TaskItem[];
  today: string;
  options: { view: TaskView; groupBy: GroupBy; filterDefaults: Partial<CreateTaskBody> };
  isFiltered: boolean;
  onClearFilters: () => void;
  onOpen: (id: string) => void;
  actions: TaskActions;
}) {
  const { items, today, options, isFiltered, onClearFilters, onOpen, actions } = props;
  const { view, groupBy, filterDefaults } = options;
  const { setCompleted, create } = actions;
  if (items.length === 0 && isFiltered) {
    return (
      <EmptyState
        title="No tasks match these filters"
        description="Clear the filters to see every task in this view."
        action={
          <Button variant="ghost" size="sm" onClick={onClearFilters}>
            Clear filters
          </Button>
        }
      />
    );
  }
  const groups = groupTasks(items, { by: groupBy, view, today }).map((group) => {
    const { addDefaults } = group;
    return addDefaults === undefined
      ? group
      : { ...group, addDefaults: { ...filterDefaults, ...addDefaults } };
  });
  return (
    <>
      {items.length === 0 ? <EmptyState {...EMPTY[view]} /> : null}
      <TaskList groups={groups} onOpen={onOpen} onComplete={setCompleted} onCreate={create} />
    </>
  );
}

function useCreatedToast(onView: (id: string) => void) {
  const toast = useToast();
  return useCallback(
    (id: string) => {
      toast({
        tone: "success",
        title: "Task created",
        action: {
          label: "View",
          run: () => {
            onView(id);
          },
        },
      });
    },
    [toast, onView],
  );
}

export function TasksScreen() {
  const [taskView, setTaskView] = useState<TaskView>("inbox");
  const [projectId, setProjectId] = useState("");
  const [priority, setPriority] = useState<PriorityFilter>("any");
  const [groupBy, setGroupBy] = useState<GroupBy>("due");
  const [openTaskId, setOpenTaskId] = useState<string | undefined>(undefined);
  const [isCreating, setCreating] = useState(false);
  const projects = useProjectOptions();
  const { view, actions } = useTasks({
    view: taskView,
    ...(projectId === "" ? {} : { projectId }),
    ...(priority === "any" ? {} : { priority }),
  });
  const openNewTask = useCallback(() => {
    setCreating(true);
  }, []);
  useNewTaskKey(openNewTask);
  const announceCreated = useCreatedToast(setOpenTaskId);
  const filterDefaults: Partial<CreateTaskBody> = projectId === "" ? {} : { projectId };
  const closeSheet = useCallback(() => {
    setOpenTaskId(undefined);
  }, []);
  const reloadList = useCallback(() => void actions.reload(), [actions]);
  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold">Tasks</h1>
          <RefreshIndicator view={view} />
        </div>
        <Button variant="primary" size="sm" onClick={openNewTask} aria-keyshortcuts="c">
          New task
        </Button>
      </div>
      <Tabs label="Task views" options={VIEWS} value={taskView} onChange={setTaskView} />
      <Toolbar
        projects={projects}
        filters={{ projectId, priority, groupBy }}
        onProject={setProjectId}
        onPriority={setPriority}
        onGroupBy={setGroupBy}
      />
      <LoadView view={view} what="tasks" onRetry={reloadList}>
        {({ items, today }) => (
          <TaskResults
            items={items}
            today={today}
            options={{ view: taskView, groupBy, filterDefaults }}
            isFiltered={projectId !== "" || priority !== "any"}
            onClearFilters={() => {
              setProjectId("");
              setPriority("any");
            }}
            onOpen={setOpenTaskId}
            actions={actions}
          />
        )}
      </LoadView>
      <NewTaskDialog
        open={isCreating}
        projects={projects}
        defaults={{ ...filterDefaults, ...defaultsFor(taskView, loadedValue(view)?.today) }}
        onClose={() => {
          setCreating(false);
        }}
        onCreate={async (body) => {
          const id = await actions.create(body);
          if (id !== undefined) announceCreated(id);
          return id;
        }}
      />
      <TaskSheet
        taskId={openTaskId}
        projects={projects}
        onClose={closeSheet}
        onChanged={reloadList}
      />
    </div>
  );
}
