"use client";
/**
 * Task row (design 02, section 7): checkbox that completes with a strike and an undo toast, title
 * that opens the task sheet, project chip, due date (danger when overdue), priority icon, and the
 * subtask and waiting counts when there are any. While selecting (bulk bar), the checkbox and the
 * title select the row instead, and a selected row shows the selected style from design 02.
 */
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { TaskItem } from "@/contracts/tasks";
import { formatDay } from "@/features/projects/format";
import { Icon } from "@/features/shell/icon";
import { useRowGestures } from "./use-row-gestures";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const PRIORITY: Record<TaskItem["priority"], { label: string; tone: string; bars: number }> = {
  high: { label: "High priority", tone: "text-danger", bars: 3 },
  medium: { label: "Medium priority", tone: "text-warning", bars: 2 },
  low: { label: "Low priority", tone: "text-muted", bars: 1 },
};

/** Three bars, filled up to the priority, so it reads without colour. */
export function PriorityIcon({ priority }: { priority: TaskItem["priority"] }) {
  const { label, tone, bars } = PRIORITY[priority];
  return (
    <svg role="img" aria-label={label} width={16} height={16} viewBox="0 0 16 16" className={tone}>
      <title>{label}</title>
      {[0, 1, 2].map((bar) => (
        <rect
          key={bar}
          x={2 + bar * 5}
          y={10 - bar * 3}
          width={3}
          height={4 + bar * 3}
          rx={1}
          fill="currentColor"
          opacity={bar < bars ? 1 : 0.25}
        />
      ))}
    </svg>
  );
}

function DueDate({ task }: { task: TaskItem }) {
  const { dueDate, isOverdue } = task;
  if (dueDate === null) return null;
  return (
    <span className={`text-sm whitespace-nowrap ${isOverdue ? "text-danger" : "text-muted"}`}>
      {isOverdue ? "Overdue · " : ""}
      {formatDay(dueDate)}
    </span>
  );
}

/** Selection mode: the row's checkbox and title select it for the bulk bar. */
export type RowSelection = { isSelected: boolean; onToggle: (id: string, isOn: boolean) => void };

function SelectControl(props: { task: TaskItem; selection: RowSelection }) {
  const { task, selection } = props;
  const { id, title } = task;
  const { isSelected, onToggle } = selection;
  const inputId = `select-task-${id}`;
  return (
    <label
      htmlFor={inputId}
      className="flex min-h-[32px] min-w-0 flex-1 cursor-pointer items-center gap-3 [@media(pointer:coarse)]:min-h-[44px]"
    >
      <input
        id={inputId}
        type="checkbox"
        aria-label={`Select: ${title}`}
        checked={isSelected}
        onChange={(event) => {
          onToggle(id, event.target.checked);
        }}
        className={`size-4 shrink-0 rounded-sm accent-[var(--accent)] [@media(pointer:coarse)]:size-[20px] ${FOCUS}`}
      />
      <span className="truncate">{title}</span>
    </label>
  );
}

function CompleteControl(props: {
  task: TaskItem;
  onOpen: (id: string) => void;
  onComplete: (task: TaskItem, isCompleted: boolean) => Promise<boolean>;
}) {
  const { task, onOpen, onComplete } = props;
  const { id, title, status } = task;
  // Ticks at once; the reload after the write confirms it, or puts it back if the write failed.
  const [shown, setShown] = useState<boolean | undefined>(undefined);
  const isDone = shown ?? status === "completed";
  return (
    <>
      {/* The label's invisible margin gives the box a 44 px target on touch (design 06). */}
      <label
        htmlFor={`complete-task-${id}`}
        className="relative flex shrink-0 cursor-pointer items-center"
      >
        <span aria-hidden="true" className="absolute -inset-[12px]" />
        <input
          id={`complete-task-${id}`}
          type="checkbox"
          aria-label={`Complete: ${title}`}
          checked={isDone}
          onChange={(event) => {
            const { checked } = event.target;
            setShown(checked);
            void onComplete(task, checked).then(() => {
              setShown(undefined);
            });
          }}
          className={`relative size-4 shrink-0 rounded-sm accent-[var(--accent)] [@media(pointer:coarse)]:size-[20px] ${FOCUS}`}
        />
      </label>
      <button
        type="button"
        onClick={() => {
          onOpen(id);
        }}
        className={`min-w-0 flex-1 truncate rounded-sm text-left ${FOCUS}`}
      >
        <span
          className={`decoration-muted transition-[text-decoration-color,color] duration-(--motion-base) ${
            isDone ? "text-muted line-through" : "decoration-transparent"
          }`}
        >
          {title}
        </span>
      </button>
    </>
  );
}

function RowMeta({ task, isProjectShown }: { task: TaskItem; isProjectShown: boolean }) {
  const { projectName, priority, subtasks, openDependencies } = task;
  const { total, completed } = subtasks;
  return (
    <span className="flex shrink-0 items-center gap-2">
      {total > 0 ? (
        <span className="hidden text-sm text-muted sm:inline">
          {completed}/{total}
        </span>
      ) : null}
      {openDependencies > 0 ? <Badge tone="warning">Waiting</Badge> : null}
      {projectName === null || !isProjectShown ? null : (
        <span className="hidden max-w-[160px] truncate md:inline">
          <Badge>{projectName}</Badge>
        </span>
      )}
      <DueDate task={task} />
      <PriorityIcon priority={priority} />
    </span>
  );
}

/** What shows behind the row while a finger drags it: Complete to the left, More to the right. */
function SwipeHint({ offset, isDone }: { offset: number; isDone: boolean }) {
  if (offset === 0) return null;
  const isRight = offset > 0;
  return (
    <span
      aria-hidden="true"
      style={{ width: Math.abs(offset) }}
      className={`absolute inset-y-0 flex items-center overflow-hidden px-3 text-sm font-medium whitespace-nowrap ${
        isRight ? "left-0 bg-success-soft text-success-soft-fg" : "right-0 justify-end bg-surface-3"
      }`}
    >
      {isRight ? (isDone ? "Not done" : "Complete") : "More"}
    </span>
  );
}

export function TaskRow(props: {
  task: TaskItem;
  onOpen: (id: string) => void;
  onComplete: (task: TaskItem, isCompleted: boolean) => Promise<boolean>;
  /** False inside a project, where every row's project is the same. */
  isProjectShown: boolean;
  selection?: RowSelection | undefined;
  /** Opens the row actions; touch screens reach it by More, swipe left or long press. */
  onMore?: ((task: TaskItem) => void) | undefined;
}) {
  const { task, onOpen, onComplete, isProjectShown, selection, onMore } = props;
  const { title, status } = task;
  const isDone = status === "completed";
  const isSelected = selection?.isSelected === true;
  const hasGestures = onMore !== undefined && selection === undefined;
  const { offset, bind } = useRowGestures({
    onComplete: () => void onComplete(task, !isDone),
    onMore: () => onMore?.(task),
  });
  return (
    <li
      {...(hasGestures ? bind : {})}
      className="relative touch-pan-y overflow-hidden border-b border-border last:border-b-0"
    >
      <SwipeHint offset={offset} isDone={isDone} />
      <div
        style={offset === 0 ? undefined : { transform: `translateX(${offset}px)` }}
        className={`relative flex min-h-[44px] items-center gap-3 border-l-2 px-1 py-1.5 ${
          isSelected ? "border-l-accent bg-surface-3" : "border-l-transparent bg-bg"
        }`}
      >
        {selection === undefined ? (
          <CompleteControl task={task} onOpen={onOpen} onComplete={onComplete} />
        ) : (
          <SelectControl task={task} selection={selection} />
        )}
        <RowMeta task={task} isProjectShown={isProjectShown} />
        {hasGestures ? (
          <button
            type="button"
            aria-label={`More actions: ${title}`}
            onClick={() => {
              onMore(task);
            }}
            className={`-my-1.5 hidden size-[44px] shrink-0 items-center justify-center rounded-md text-muted [@media(pointer:coarse)]:flex ${FOCUS}`}
          >
            <Icon name="more" size={20} />
          </button>
        ) : null}
      </div>
    </li>
  );
}
