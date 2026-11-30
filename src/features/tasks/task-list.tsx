"use client";
/**
 * Task list (design 04, section 6): rows grouped by due date or project, with an "Add task…" input
 * at the top of each group that takes the group's date or project.
 */
import { useCallback, useState } from "react";
import type { CreateTaskBody, TaskItem } from "@/contracts/tasks";
import type { TaskGroup } from "./group";
import { TaskRow } from "./task-row";
import { TaskActionSheet } from "./task-row-actions";

/** Present while selecting for the bulk bar. */
export type ListSelection = {
  chosenIds: ReadonlySet<string>;
  onToggle: (id: string, isOn: boolean) => void;
};

function rowSelection(selection: ListSelection | undefined, id: string) {
  if (selection === undefined) return undefined;
  const { chosenIds, onToggle } = selection;
  return { isSelected: chosenIds.has(id), onToggle };
}

function AddRow(props: {
  group: TaskGroup;
  defaults: Partial<CreateTaskBody>;
  onCreate: (body: Partial<CreateTaskBody>) => Promise<string | undefined>;
}) {
  const { group, defaults, onCreate } = props;
  const { key, label } = group;
  const [title, setTitle] = useState("");
  const [isSaving, setSaving] = useState(false);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = title.trim();
        if (trimmed === "" || isSaving) return;
        setSaving(true);
        void onCreate({ ...defaults, title: trimmed }).then((id) => {
          setSaving(false);
          if (id !== undefined) setTitle("");
        });
      }}
    >
      <input
        id={`add-task-${key}`}
        aria-label={`Add task to ${label}`}
        placeholder="Add task…"
        maxLength={300}
        value={title}
        aria-busy={isSaving || undefined}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
        className="h-9 w-full rounded-md border border-transparent bg-transparent px-1 text-sm placeholder:text-muted hover:border-border focus-visible:border-border-strong focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:h-[44px]"
      />
    </form>
  );
}

export function TaskList(props: {
  groups: readonly TaskGroup[];
  onOpen: (id: string) => void;
  onComplete: (task: TaskItem, isCompleted: boolean) => Promise<boolean>;
  onCreate: (body: Partial<CreateTaskBody>) => Promise<string | undefined>;
  isProjectShown?: boolean;
  selection?: ListSelection | undefined;
  /** Enables the row actions sheet (More, swipe left, long press) with Delete. */
  onRemove?: ((task: TaskItem) => Promise<boolean>) | undefined;
}) {
  const {
    groups,
    onOpen,
    onComplete,
    onCreate,
    isProjectShown = true,
    selection,
    onRemove,
  } = props;
  const [moreTask, setMoreTask] = useState<TaskItem | undefined>(undefined);
  const closeMore = useCallback(() => {
    setMoreTask(undefined);
  }, []);
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => {
        const { key, label, items, addDefaults } = group;
        const headingId = `task-group-${key}`;
        return (
          <section key={key} aria-labelledby={headingId} className="flex flex-col gap-1">
            <h2 id={headingId} className="flex items-baseline gap-2 text-sm font-semibold">
              {label}
              <span className="font-normal text-muted">{items.length}</span>
            </h2>
            {addDefaults === undefined || selection !== undefined ? null : (
              <AddRow group={group} defaults={addDefaults} onCreate={onCreate} />
            )}
            {items.length === 0 ? null : (
              <ul aria-label={`${label} tasks`}>
                {items.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    onOpen={onOpen}
                    onComplete={onComplete}
                    isProjectShown={isProjectShown}
                    selection={rowSelection(selection, task.id)}
                    onMore={onRemove === undefined ? undefined : setMoreTask}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {onRemove === undefined ? null : (
        <TaskActionSheet
          task={moreTask}
          onClose={closeMore}
          onOpen={onOpen}
          onComplete={onComplete}
          onRemove={onRemove}
        />
      )}
    </div>
  );
}
