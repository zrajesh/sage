"use client";
/**
 * Home: Today's tasks (design 04, section 3). Responsibility: the first seven tasks of the Today
 * view, completing a task from its row, the task sheet for a row, and "Add task" with the New task
 * dialog set to today. Public: TodayTasksSection.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import type { TaskList } from "@/features/tasks/api";
import { NewTaskDialog } from "@/features/tasks/new-task-dialog";
import { TaskRow } from "@/features/tasks/task-row";
import { TaskSheet } from "@/features/tasks/task-sheet";
import { useCreateWithToast } from "@/features/tasks/tasks-header";
import { useProjectOptions } from "@/features/tasks/use-project-options";
import type { TaskActions } from "@/features/tasks/use-tasks";
import { LoadView as LoadViewBlock } from "@/features/shell/load-view";
import { loadedValue, type LoadView } from "@/features/shell/use-load";
import { CardLink, HomeCard } from "./home-card";
import { CardEmpty } from "./sections";

const TASKS_SHOWN = 7;

function TaskRows(props: { list: TaskList; actions: TaskActions; onOpen: (id: string) => void }) {
  const { list, actions, onOpen } = props;
  const { items } = list;
  if (items.length === 0) {
    return <CardEmpty>Nothing is due or planned for today.</CardEmpty>;
  }
  const shown = items.slice(0, TASKS_SHOWN);
  return (
    <>
      <ul aria-label="Today's tasks" className="-mx-4">
        {shown.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            onOpen={onOpen}
            onComplete={actions.setCompleted}
            isProjectShown
          />
        ))}
      </ul>
      {items.length > shown.length ? (
        <p className="mt-2 text-sm text-muted">{items.length - shown.length} more in Today.</p>
      ) : null}
    </>
  );
}

export function TodayTasksSection(props: {
  view: LoadView<TaskList>;
  actions: TaskActions;
  /** The owner's local date from the page, so "Add task" is due today even before the list loads. */
  today: string;
}) {
  const { view, actions, today } = props;
  const projects = useProjectOptions();
  const [openTaskId, setOpenTaskId] = useState<string | undefined>(undefined);
  const [isCreating, setCreating] = useState(false);
  const create = useCreateWithToast(actions.create, setOpenTaskId);
  const reload = useCallback(() => void actions.reload(), [actions]);
  return (
    <HomeCard
      id="tasks"
      title="Today's tasks"
      view={view}
      actions={
        <>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setCreating(true);
            }}
          >
            Add task
          </Button>
          <CardLink href="/tasks">Open tasks</CardLink>
        </>
      }
    >
      <LoadViewBlock view={view} what="today's tasks" onRetry={reload}>
        {(list) => <TaskRows list={list} actions={actions} onOpen={setOpenTaskId} />}
      </LoadViewBlock>
      <NewTaskDialog
        open={isCreating}
        projects={projects}
        defaults={{ status: "planned", dueDate: loadedValue(view)?.today ?? today }}
        onClose={() => {
          setCreating(false);
        }}
        onCreate={create}
      />
      <TaskSheet
        taskId={openTaskId}
        projects={projects}
        onClose={() => {
          setOpenTaskId(undefined);
        }}
        onChanged={reload}
      />
    </HomeCard>
  );
}
