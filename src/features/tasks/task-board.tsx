"use client";
/**
 * Task board (design 04, section 6; design 02 board column): columns Planned, In progress, Blocked
 * and Completed with counts. Cards are dragged between columns with a pointer, and each card has a
 * "Move to" menu as the keyboard path.
 */
import { useState, type DragEvent } from "react";
import { Select } from "@/components/ui/field";
import type { TaskItem } from "@/contracts/tasks";
import { formatDay } from "@/features/projects/format";
import { PriorityIcon } from "./task-row";
import { BOARD_COLUMNS, type BoardColumn } from "./use-board";

const DRAG_TYPE = "application/x-sage-task";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const MOVE_OPTIONS = BOARD_COLUMNS.map(({ status, label }) => ({ value: status, label }));

function isBoardColumn(status: TaskItem["status"]): status is BoardColumn {
  return BOARD_COLUMNS.some((column) => column.status === status);
}

function BoardCard(props: {
  task: TaskItem;
  column: BoardColumn;
  onOpen: (id: string) => void;
  onMove: (task: TaskItem, status: BoardColumn) => void;
}) {
  const { task, column, onOpen, onMove } = props;
  const { id, title, dueDate, isOverdue, priority, projectName } = task;
  return (
    // Dragging is the pointer path; the "Move to" menu on every card is the keyboard path.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <li
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, id);
        event.dataTransfer.effectAllowed = "move";
      }}
      className="flex cursor-grab flex-col gap-2 rounded-md border border-border bg-surface p-3 shadow-1"
    >
      <button
        type="button"
        onClick={() => {
          onOpen(id);
        }}
        className={`rounded-sm text-left break-words ${FOCUS}`}
      >
        {title}
      </button>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <PriorityIcon priority={priority} />
        {dueDate === null ? null : (
          <span className={isOverdue ? "text-danger" : ""}>
            {isOverdue ? "Overdue · " : ""}
            {formatDay(dueDate)}
          </span>
        )}
        {projectName === null ? null : <span className="truncate">{projectName}</span>}
      </div>
      <Select
        id={`move-${id}`}
        aria-label={`Move: ${title}`}
        value={column}
        options={MOVE_OPTIONS}
        onChange={(status) => {
          onMove(task, status);
        }}
      />
    </li>
  );
}

function Column(props: {
  column: (typeof BOARD_COLUMNS)[number];
  tasks: TaskItem[];
  onOpen: (id: string) => void;
  onMove: (task: TaskItem, status: BoardColumn) => void;
  onDropTask: (id: string, status: BoardColumn) => void;
}) {
  const { column, tasks, onOpen, onMove, onDropTask } = props;
  const { status, label } = column;
  const [isOver, setOver] = useState(false);
  const accept = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    setOver(true);
  };
  const headingId = `board-${status}`;
  return (
    // A drop target for the pointer path; the cards' "Move to" menus are the keyboard path.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      aria-labelledby={headingId}
      onDragOver={accept}
      onDragEnter={accept}
      onDragLeave={(event) => {
        // Moving onto a card inside the column also fires dragleave; only leaving the column counts.
        const { currentTarget, relatedTarget } = event;
        if (relatedTarget instanceof Node && currentTarget.contains(relatedTarget)) return;
        setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const id = event.dataTransfer.getData(DRAG_TYPE);
        if (id !== "") onDropTask(id, status);
      }}
      className={`flex min-h-40 flex-col gap-2 rounded-lg bg-surface-2 p-2 ${isOver ? "outline-2 outline-ring" : ""}`}
    >
      <h2 id={headingId} className="flex items-baseline gap-2 px-1 text-sm font-semibold">
        {label}
        <span className="font-normal text-muted">{tasks.length}</span>
      </h2>
      <ul aria-label={`${label} tasks`} className="flex flex-col gap-2">
        {tasks.map((task) => (
          <BoardCard key={task.id} task={task} column={status} onOpen={onOpen} onMove={onMove} />
        ))}
      </ul>
    </section>
  );
}

export function TaskBoard(props: {
  items: TaskItem[];
  onOpen: (id: string) => void;
  onMove: (task: TaskItem, status: BoardColumn) => void;
}) {
  const { items, onOpen, onMove } = props;
  const onDropTask = (id: string, status: BoardColumn) => {
    const task = items.find((item) => item.id === id);
    if (task !== undefined) onMove(task, status);
  };
  return (
    <div className="grid grid-cols-4 gap-3">
      {BOARD_COLUMNS.map((column) => (
        <Column
          key={column.status}
          column={column}
          tasks={items.filter(({ status }) => isBoardColumn(status) && status === column.status)}
          onOpen={onOpen}
          onMove={onMove}
          onDropTask={onDropTask}
        />
      ))}
    </div>
  );
}
