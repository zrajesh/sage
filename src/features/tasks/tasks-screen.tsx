"use client";
/**
 * Tasks (design 04, section 6): view tabs, filters by project and priority, grouping by due date
 * or project, the grouped list with inline add, bulk selection with the bulk bar, the New task
 * dialog (`C`), the task sheet, and pull to refresh on touch screens.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Tabs } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import type { CreateTaskBody, TaskItem, TaskView } from "@/contracts/tasks";
import { LoadView } from "@/features/shell/load-view";
import { loadedValue } from "@/features/shell/use-load";
import { useDayFormat } from "@/features/projects/use-day-format";
import { PullIndicator, usePullToRefresh } from "@/features/shell/use-pull-to-refresh";
import type { TaskList as TaskListData } from "./api";
import { BoardPanel } from "./board-panel";
import { BulkBar } from "./bulk-bar";
import { groupTasks, type GroupBy } from "./group";
import { NewTaskDialog } from "./new-task-dialog";
import { TaskList, type ListSelection } from "./task-list";
import { TaskSheet } from "./task-sheet";
import { NewTaskFab, TasksHeader, useCreateWithToast, useNewTaskDialog } from "./tasks-header";
import { Toolbar, useTaskFilters } from "./tasks-toolbar";
import { useBulkSelection } from "./use-bulk-selection";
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
  const { setCompleted, create, remove } = actions;
  const dayLabel = useDayFormat();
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
  const groups = groupTasks(items, { by: groupBy, view, today, dayLabel }).map((group) => {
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
        onRemove={remove}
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

/** The bulk bar while selecting; otherwise the floating New task button on phones. */
function BottomAction(props: {
  bulk: ReturnType<typeof useBulkSelection>;
  isSelecting: boolean;
  projects: ReturnType<typeof useProjectOptions>;
  onNewTask: () => void;
}) {
  const { bulk, isSelecting, projects, onNewTask } = props;
  const { selected, isBusy, apply, stop } = bulk;
  if (!isSelecting) return <NewTaskFab onNewTask={onNewTask} />;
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

/** The board has no Inbox column, so a task made there starts planned and shows on it. */
function startOnBoard(defaults: Partial<CreateTaskBody>): Partial<CreateTaskBody> {
  const { status } = defaults;
  return status === undefined || status === "inbox" ? { ...defaults, status: "planned" } : defaults;
}

/** The open task sheet, and a count of changes made in it so the board reloads too. */
function useOpenTask(reloadList: () => void) {
  const [openTaskId, setOpenTaskId] = useState<string | undefined>(undefined);
  const [changeCount, setChangeCount] = useState(0);
  const closeSheet = useCallback(() => {
    setOpenTaskId(undefined);
  }, []);
  const reloadBoard = useCallback(() => {
    setChangeCount((count) => count + 1);
  }, []);
  const onTaskChanged = useCallback(() => {
    reloadList();
    reloadBoard();
  }, [reloadList, reloadBoard]);
  return { openTaskId, setOpenTaskId, changeCount, closeSheet, onTaskChanged, reloadBoard };
}

/** Creates with a toast, and reloads the board too so a task made there shows at once. */
function useCreateEverywhere(
  create: TaskActions["create"],
  reloadBoard: () => void,
  onView: (id: string) => void,
): TaskActions["create"] {
  const createAndShow = useCallback(
    async (body: Partial<CreateTaskBody>) => {
      const id = await create(body);
      if (id !== undefined) reloadBoard();
      return id;
    },
    [create, reloadBoard],
  );
  return useCreateWithToast(createAndShow, onView);
}

/** `initial` is the Inbox list the page loaded on the server, when that read worked. */
export function TasksScreen({ initial }: { initial: TaskListData | undefined }) {
  const [taskView, setTaskView] = useState<TaskView>("inbox");
  const projects = useProjectOptions();
  const { state, set, filters, clearFilters } = useTaskFilters();
  const { projectId, priority, groupBy, layout } = state;
  const { setProjectId, setPriority, setGroupBy, setLayout } = set;
  const isBoard = layout === "board";
  const { view, actions } = useTasks({ ...filters, view: taskView, isHidden: isBoard, initial });
  const reloadList = useCallback(() => void actions.reload(), [actions]);
  const { openTaskId, setOpenTaskId, changeCount, closeSheet, onTaskChanged, reloadBoard } =
    useOpenTask(reloadList);
  const pulled = usePullToRefresh(onTaskChanged);
  const { isCreating, openNewTask, closeNewTask } = useNewTaskDialog();
  const createWithToast = useCreateEverywhere(actions.create, reloadBoard, setOpenTaskId);
  const filterDefaults: Partial<CreateTaskBody> = projectId === "" ? {} : { projectId };
  const viewDefaults = { ...filterDefaults, ...defaultsFor(taskView, loadedValue(view)?.today) };
  const bulk = useBulkSelection({ items: loadedValue(view)?.items, onChanged: reloadList });
  const { isSelecting, chosenIds, toggle, setMany, start, stop } = bulk;
  const selection = isSelecting && !isBoard ? { chosenIds, onToggle: toggle, setMany } : undefined;
  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5">
      <PullIndicator height={pulled} />
      <TasksHeader view={view} onNewTask={openNewTask} />
      {layout === "list" ? (
        <Tabs label="Task views" options={VIEWS} value={taskView} onChange={setTaskView} />
      ) : null}
      <Toolbar
        projects={projects}
        filters={state}
        handlers={{
          onProject: setProjectId,
          onPriority: setPriority,
          onGroupBy: setGroupBy,
          onLayout: (next) => {
            stop();
            setLayout(next);
          },
          onSelect: start,
        }}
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
      <BottomAction
        bulk={bulk}
        isSelecting={selection !== undefined}
        projects={projects}
        onNewTask={openNewTask}
      />
      <NewTaskDialog
        open={isCreating}
        projects={projects}
        defaults={isBoard ? startOnBoard(viewDefaults) : viewDefaults}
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
