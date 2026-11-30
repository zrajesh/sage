"use client";
/**
 * Tasks (design 04, section 6): view tabs, filters by project and priority, grouping by due date
 * or project, the grouped list with inline add, the New task dialog (`C`), and the task sheet.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { SegmentedControl, Tabs } from "@/components/ui/controls";
import { Select } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { ProjectItem } from "@/contracts/projects";
import type { CreateTaskBody, TaskItem, TaskView } from "@/contracts/tasks";
import { LoadView, RefreshIndicator } from "@/features/shell/load-view";
import { loadedValue } from "@/features/shell/use-load";
import { BoardPanel } from "./board-panel";
import { groupTasks, type GroupBy } from "./group";
import { NewTaskDialog } from "./new-task-dialog";
import { TaskList } from "./task-list";
import { TaskSheet } from "./task-sheet";
import { useNewTaskKey } from "./use-new-task-key";
import { useProjectOptions } from "./use-project-options";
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
type Layout = "list" | "board";
const LAYOUTS: { value: Layout; label: string }[] = [
  { value: "list", label: "List" },
  { value: "board", label: "Board" },
];

function Toolbar(props: {
  projects: readonly ProjectItem[];
  filters: { projectId: string; priority: PriorityFilter; groupBy: GroupBy; layout: Layout };
  onProject: (id: string) => void;
  onPriority: (priority: PriorityFilter) => void;
  onGroupBy: (groupBy: GroupBy) => void;
  onLayout: (layout: Layout) => void;
}) {
  const { projects, filters, onProject, onPriority, onGroupBy, onLayout } = props;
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
      {/* Phones keep the list: the view tabs already split tasks by status (design 06). */}
      <div className="ml-auto hidden md:block">
        <SegmentedControl label="Layout" options={LAYOUTS} value={layout} onChange={onLayout} />
      </div>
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

/** Creates a task and offers to open it in a "Task created" toast. */
function useCreateWithToast(
  create: TaskActions["create"],
  onView: (id: string) => void,
): TaskActions["create"] {
  const toast = useToast();
  return useCallback(
    async (body) => {
      const id = await create(body);
      if (id === undefined) return undefined;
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
      return id;
    },
    [create, toast, onView],
  );
}

/** The New task dialog's open state, opened by the button or the `C` key. */
function useNewTaskDialog() {
  const [isCreating, setCreating] = useState(false);
  const openNewTask = useCallback(() => {
    setCreating(true);
  }, []);
  const closeNewTask = useCallback(() => {
    setCreating(false);
  }, []);
  useNewTaskKey(openNewTask);
  return { isCreating, openNewTask, closeNewTask };
}

type LoadViewState = ReturnType<typeof useTasks>["view"];

function TasksHeader(props: { view: LoadViewState; onNewTask: () => void }) {
  const { view, onNewTask } = props;
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold">Tasks</h1>
        <RefreshIndicator view={view} />
      </div>
      <Button variant="primary" size="sm" onClick={onNewTask} aria-keyshortcuts="c">
        New task
      </Button>
    </div>
  );
}

export function TasksScreen() {
  const [taskView, setTaskView] = useState<TaskView>("inbox");
  const [projectId, setProjectId] = useState("");
  const [priority, setPriority] = useState<PriorityFilter>("any");
  const [groupBy, setGroupBy] = useState<GroupBy>("due");
  const [openTaskId, setOpenTaskId] = useState<string | undefined>(undefined);
  const [layout, setLayout] = useState<Layout>("list");
  const [changeCount, setChangeCount] = useState(0);
  const projects = useProjectOptions();
  const filters = {
    ...(projectId === "" ? {} : { projectId }),
    ...(priority === "any" ? {} : { priority }),
  };
  const { view, actions } = useTasks({ view: taskView, ...filters });
  const { isCreating, openNewTask, closeNewTask } = useNewTaskDialog();
  const createWithToast = useCreateWithToast(actions.create, setOpenTaskId);
  const filterDefaults: Partial<CreateTaskBody> = projectId === "" ? {} : { projectId };
  const closeSheet = useCallback(() => {
    setOpenTaskId(undefined);
  }, []);
  const reloadList = useCallback(() => void actions.reload(), [actions]);
  const onTaskChanged = useCallback(() => {
    reloadList();
    setChangeCount((count) => count + 1);
  }, [reloadList]);
  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5">
      <TasksHeader view={view} onNewTask={openNewTask} />
      {layout === "list" ? (
        <Tabs label="Task views" options={VIEWS} value={taskView} onChange={setTaskView} />
      ) : null}
      <Toolbar
        projects={projects}
        filters={{ projectId, priority, groupBy, layout }}
        onProject={setProjectId}
        onPriority={setPriority}
        onGroupBy={setGroupBy}
        onLayout={setLayout}
      />
      {layout === "board" ? (
        <BoardPanel filters={filters} changeCount={changeCount} onOpen={setOpenTaskId} />
      ) : (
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
      )}
      <NewTaskDialog
        open={isCreating}
        projects={projects}
        defaults={{ ...filterDefaults, ...defaultsFor(taskView, loadedValue(view)?.today) }}
        onClose={closeNewTask}
        onCreate={createWithToast}
      />
      <TaskSheet
        taskId={openTaskId}
        projects={projects}
        onClose={closeSheet}
        onChanged={onTaskChanged}
      />
    </div>
  );
}
