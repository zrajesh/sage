"use client";
/**
 * Tasks (design 04, section 6): view tabs, filters by project and priority, grouping by due date
 * or project, the grouped list with inline add, bulk selection with the bulk bar, the New task
 * dialog (`C`), and the task sheet.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Tabs } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { CreateTaskBody, TaskItem, TaskView } from "@/contracts/tasks";
import { LoadView, RefreshIndicator } from "@/features/shell/load-view";
import { loadedValue } from "@/features/shell/use-load";
import { BoardPanel } from "./board-panel";
import { BulkBar } from "./bulk-bar";
import { groupTasks, type GroupBy } from "./group";
import { NewTaskDialog } from "./new-task-dialog";
import { TaskList, type ListSelection } from "./task-list";
import { TaskSheet } from "./task-sheet";
import { Toolbar, type Layout, type PriorityFilter } from "./tasks-toolbar";
import { useBulkSelection } from "./use-bulk-selection";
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
  selection: (ListSelection & { setMany: (ids: string[], isOn: boolean) => void }) | undefined;
}) {
  const { items, today, options, isFiltered, onClearFilters, onOpen, actions, selection } = props;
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
      {selection === undefined || items.length === 0 ? null : (
        <SelectAll items={items} selection={selection} />
      )}
      <TaskList
        groups={groups}
        onOpen={onOpen}
        onComplete={setCompleted}
        onCreate={create}
        selection={selection}
      />
    </>
  );
}

function SelectAll(props: {
  items: readonly TaskItem[];
  selection: ListSelection & { setMany: (ids: string[], isOn: boolean) => void };
}) {
  const { items, selection } = props;
  const { chosenIds, setMany } = selection;
  const chosen = items.filter(({ id }) => chosenIds.has(id)).length;
  return (
    <Checkbox
      id="select-all-tasks"
      label="Select all"
      checked={chosen === items.length}
      indeterminate={chosen > 0 && chosen < items.length}
      onChange={(isOn) => {
        setMany(
          items.map(({ id }) => id),
          isOn,
        );
      }}
    />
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

/** Filters, grouping and layout of the Tasks screen. */
function useTaskFilters() {
  const [projectId, setProjectId] = useState("");
  const [priority, setPriority] = useState<PriorityFilter>("any");
  const [groupBy, setGroupBy] = useState<GroupBy>("due");
  const [layout, setLayout] = useState<Layout>("list");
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

function BulkArea(props: {
  bulk: ReturnType<typeof useBulkSelection>;
  projects: ReturnType<typeof useProjectOptions>;
}) {
  const { bulk, projects } = props;
  const { selected, isBusy, apply, stop } = bulk;
  return (
    <BulkBar
      count={selected.length}
      projects={projects}
      isBusy={isBusy}
      onApply={(change) => void apply(change)}
      onCancel={stop}
    />
  );
}

export function TasksScreen() {
  const [taskView, setTaskView] = useState<TaskView>("inbox");
  const [openTaskId, setOpenTaskId] = useState<string | undefined>(undefined);
  const [changeCount, setChangeCount] = useState(0);
  const projects = useProjectOptions();
  const { state, set, filters, clearFilters } = useTaskFilters();
  const { projectId, priority, groupBy, layout } = state;
  const { setProjectId, setPriority, setGroupBy, setLayout } = set;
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
  const bulk = useBulkSelection({ items: loadedValue(view)?.items, onChanged: reloadList });
  const { isSelecting, chosenIds, toggle, setMany, start, stop } = bulk;
  const selection =
    isSelecting && layout === "list" ? { chosenIds, onToggle: toggle, setMany } : undefined;
  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5">
      <TasksHeader view={view} onNewTask={openNewTask} />
      {layout === "list" ? (
        <Tabs label="Task views" options={VIEWS} value={taskView} onChange={setTaskView} />
      ) : null}
      <Toolbar
        projects={projects}
        filters={state}
        onProject={setProjectId}
        onPriority={setPriority}
        onGroupBy={setGroupBy}
        onLayout={(next) => {
          stop();
          setLayout(next);
        }}
        onSelect={start}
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
              onClearFilters={clearFilters}
              onOpen={setOpenTaskId}
              actions={actions}
              selection={selection}
            />
          )}
        </LoadView>
      )}
      {selection === undefined ? null : <BulkArea bulk={bulk} projects={projects} />}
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
