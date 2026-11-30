"use client";
/**
 * A project's Tasks tab (design 04, section 8): the project's open tasks grouped by due date, with
 * inline add, New task and the task sheet. New tasks here always belong to the project.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { LoadView } from "@/features/shell/load-view";
import { NoneYet, TabSection } from "@/features/projects/item-list";
import type { TaskItem } from "@/contracts/tasks";
import { groupTasks, type TaskGroup } from "./group";
import { NewTaskDialog } from "./new-task-dialog";
import { TaskList } from "./task-list";
import { TaskSheet } from "./task-sheet";
import { useProjectOptions } from "./use-project-options";
import { useTasks } from "./use-tasks";

/** Groups by due date; every inline add joins the project, and an empty tab still offers one. */
function projectGroups(
  items: TaskItem[],
  context: { today: string; projectId: string },
): TaskGroup[] {
  const { today, projectId } = context;
  const groups = groupTasks(items, { by: "due", view: "open", today });
  const shown: TaskGroup[] =
    groups.length > 0
      ? groups
      : [{ key: "none", label: "No due date", items: [], addDefaults: { status: "planned" } }];
  return shown.map((group) => {
    const { addDefaults } = group;
    return addDefaults === undefined
      ? group
      : { ...group, addDefaults: { ...addDefaults, projectId } };
  });
}

export function ProjectTasksTab({ projectId }: { projectId: string }) {
  const projects = useProjectOptions();
  const { view, actions } = useTasks({ view: "open", projectId });
  const { create, setCompleted, remove, reload } = actions;
  const [openTaskId, setOpenTaskId] = useState<string | undefined>(undefined);
  const [isCreating, setCreating] = useState(false);
  const closeSheet = useCallback(() => {
    setOpenTaskId(undefined);
  }, []);
  const reloadList = useCallback(() => void reload(), [reload]);
  return (
    <TabSection
      title="Tasks"
      action={
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setCreating(true);
          }}
        >
          New task
        </Button>
      }
    >
      <LoadView view={view} what="tasks" onRetry={reloadList}>
        {({ items, today }) => (
          <>
            {items.length === 0 ? (
              <NoneYet>No open tasks yet. Add one below or with New task.</NoneYet>
            ) : null}
            <TaskList
              groups={projectGroups(items, { today, projectId })}
              onOpen={setOpenTaskId}
              onComplete={setCompleted}
              onCreate={create}
              isProjectShown={false}
              onRemove={remove}
            />
          </>
        )}
      </LoadView>
      <NewTaskDialog
        open={isCreating}
        projects={projects}
        defaults={{ status: "planned", projectId }}
        onClose={() => {
          setCreating(false);
        }}
        onCreate={create}
      />
      <TaskSheet
        taskId={openTaskId}
        projects={projects}
        onClose={closeSheet}
        onChanged={reloadList}
      />
    </TabSection>
  );
}
