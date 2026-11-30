"use client";
/**
 * Subtasks and dependencies in the task sheet (design 04, section 6). Subtasks are a checklist with
 * an add field. Dependencies list what this task waits for and what waits for it; the picker
 * searches open tasks by title, and a link that would make tasks wait for each other is refused
 * with an inline message.
 */
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import { TextInput } from "@/components/ui/field";
import type { TaskDetail, TaskItem } from "@/contracts/tasks";
import { resultValue } from "@/features/shell/load-result";
import { fetchTasks } from "./api";
import { STATUS_LABELS } from "./task-fields";
import type { TaskSheetActions } from "./use-task";

const SEARCH_DELAY_MS = 250;

function SubtaskRow(props: { subtask: TaskItem; actions: TaskSheetActions }) {
  const { subtask, actions } = props;
  const { id, title, status } = subtask;
  // Ticks at once; the reload after the write confirms it, or puts it back if the write failed.
  const [shown, setShown] = useState<boolean | undefined>(undefined);
  return (
    <li>
      <Checkbox
        id={`subtask-${id}`}
        label={title}
        checked={shown ?? status === "completed"}
        onChange={(isDone) => {
          setShown(isDone);
          void actions.setSubtaskDone(subtask, isDone).then(() => {
            setShown(undefined);
          });
        }}
      />
    </li>
  );
}

export function SubtaskList(props: { subtasks: readonly TaskItem[]; actions: TaskSheetActions }) {
  const { subtasks, actions } = props;
  const [title, setTitle] = useState("");
  const done = subtasks.filter(({ status }) => status === "completed").length;
  return (
    <section aria-labelledby="subtasks-heading" className="flex flex-col gap-1">
      <h3 id="subtasks-heading" className="flex items-baseline gap-2 font-semibold">
        Subtasks
        {subtasks.length > 0 ? (
          <span className="text-sm font-normal text-muted">
            {done} of {subtasks.length} done
          </span>
        ) : null}
      </h3>
      {subtasks.length === 0 ? null : (
        <ul aria-label="Subtasks">
          {subtasks.map((subtask) => (
            <SubtaskRow key={subtask.id} subtask={subtask} actions={actions} />
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = title.trim();
          if (trimmed === "") return;
          void actions.addSubtask(trimmed).then((isSaved) => {
            if (isSaved) setTitle("");
          });
        }}
      >
        <TextInput
          id="new-subtask"
          aria-label="New subtask"
          placeholder="Add subtask…"
          maxLength={300}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
        <Button type="submit">Add</Button>
      </form>
    </section>
  );
}

/** Open tasks whose titles contain `search`, without the ones that cannot be chosen. */
function useTaskSearch(search: string, excluded: ReadonlySet<string>) {
  const [found, setFound] = useState<TaskItem[]>([]);
  const trimmed = search.trim();
  useEffect(() => {
    if (trimmed === "") return;
    let isCurrent = true;
    const timer = setTimeout(() => {
      void fetchTasks({ view: "open", search: trimmed }).then((result) => {
        const value = resultValue(result);
        if (isCurrent && value !== undefined) setFound(value.items);
      });
    }, SEARCH_DELAY_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [trimmed]);
  return trimmed === "" ? [] : found.filter(({ id }) => !excluded.has(id)).slice(0, 6);
}

function DependencyPicker(props: { detail: TaskDetail; actions: TaskSheetActions }) {
  const { detail, actions } = props;
  const { task, dependsOn, subtasks } = detail;
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const excluded = new Set([
    task.id,
    ...dependsOn.map(({ id }) => id),
    ...subtasks.map(({ id }) => id),
  ]);
  const found = useTaskSearch(search, excluded);
  return (
    <div className="flex flex-col gap-1">
      <TextInput
        id="dependency-search"
        aria-label="Find a task this one waits for"
        aria-describedby={error === undefined ? undefined : "dependency-search-message"}
        placeholder="Waits for…"
        invalid={error !== undefined}
        maxLength={100}
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setError(undefined);
        }}
      />
      {error === undefined ? null : (
        <p id="dependency-search-message" role="alert" className="text-sm text-danger-soft-fg">
          {error}
        </p>
      )}
      {found.length === 0 ? null : (
        <ul aria-label="Matching tasks" className="flex flex-col">
          {found.map(({ id, title }) => (
            <li key={id}>
              <Button
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => {
                  void actions.waitFor(id).then((refusal) => {
                    setError(refusal);
                    if (refusal === undefined) setSearch("");
                  });
                }}
              >
                <span className="truncate">Wait for: {title}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DependencyList(props: { detail: TaskDetail; actions: TaskSheetActions }) {
  const { detail, actions } = props;
  const { dependsOn, blocks } = detail;
  return (
    <section aria-labelledby="dependencies-heading" className="flex flex-col gap-2">
      <h3 id="dependencies-heading" className="font-semibold">
        Dependencies
      </h3>
      {dependsOn.length === 0 ? (
        <p className="text-sm text-muted">This task waits for nothing.</p>
      ) : (
        <ul aria-label="Waits for" className="flex flex-col gap-1">
          {dependsOn.map(({ id, title, status }) => (
            <li key={id} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate">
                {title} <span className="text-sm text-muted">· {STATUS_LABELS[status]}</span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove dependency: ${title}`}
                onClick={() => void actions.stopWaitingFor(id)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <DependencyPicker detail={detail} actions={actions} />
      {blocks.length === 0 ? null : (
        <p className="text-sm text-muted">
          Waiting for this: {blocks.map(({ title }) => title).join(", ")}
        </p>
      )}
    </section>
  );
}
