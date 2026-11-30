"use client";
/**
 * Task row (design 02, section 7): checkbox that completes with a strike and an undo toast, title
 * that opens the task sheet, project chip, due date (danger when overdue), priority icon, and the
 * subtask and waiting counts when there are any.
 */
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { TaskItem } from "@/contracts/tasks";
import { formatDay } from "@/features/projects/format";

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

export function TaskRow(props: {
  task: TaskItem;
  onOpen: (id: string) => void;
  onComplete: (task: TaskItem, isCompleted: boolean) => Promise<boolean>;
  /** False inside a project, where every row's project is the same. */
  isProjectShown: boolean;
}) {
  const { task, onOpen, onComplete, isProjectShown } = props;
  const { id, title, status, projectName, priority, subtasks, openDependencies } = task;
  // Ticks at once; the reload after the write confirms it, or puts it back if the write failed.
  const [shown, setShown] = useState<boolean | undefined>(undefined);
  const isDone = shown ?? status === "completed";
  const { total, completed } = subtasks;
  return (
    <li className="flex min-h-[44px] items-center gap-3 border-b border-border px-1 py-1.5 last:border-b-0">
      <input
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
        className={`size-4 shrink-0 rounded-sm accent-[var(--accent)] [@media(pointer:coarse)]:size-5 ${FOCUS}`}
      />
      <button
        type="button"
        onClick={() => {
          onOpen(id);
        }}
        className={`min-w-0 flex-1 truncate rounded-sm text-left ${FOCUS}`}
      >
        <span
          className={`decoration-muted transition-[text-decoration-color,color] duration-[180ms] ${
            isDone ? "text-muted line-through" : "decoration-transparent"
          }`}
        >
          {title}
        </span>
      </button>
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
    </li>
  );
}
