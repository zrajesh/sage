/**
 * Shared data table (design 02, section 4; ADR-180). Responsibility: the table frame that scrolls
 * sideways inside itself with a fade at the edge (design 06, rule 5), muted header cells, 40 px
 * rows, right-aligned tabular numbers, sortable column headers and loading rows that keep the
 * column widths. Public: Table, HeaderCell, SortableHeader, Row, RowHeader, Cell, LoadingRows,
 * nextSortDirection.
 */
import type { ReactNode } from "react";
import { Skeleton } from "./surface";

export type CellAlign = "start" | "end";
export type SortDirection = "ascending" | "descending" | "none";

const ALIGN_CLASS: Record<CellAlign, string> = {
  start: "text-left",
  end: "text-right tabular-nums",
};
const HEADER_CLASS = "px-3 py-2 text-xs font-medium whitespace-nowrap text-muted";
const CELL_CLASS = "px-3 py-2";

/**
 * The frame. The caption names the table and its scrolling region; it is visually hidden unless
 * `isCaptionShown`. The region is focusable so a keyboard can scroll a wide table. Inline-size
 * containment keeps a wide table from widening its card or grid cell: it scrolls instead. With
 * `maxHeightClass` (for example `max-h-96`) the body scrolls and the header row stays on top.
 */
export function Table({
  caption,
  isCaptionShown = false,
  maxHeightClass,
  children,
  head,
}: {
  caption: string;
  isCaptionShown?: boolean;
  maxHeightClass?: string;
  head: ReactNode;
  children: ReactNode;
}) {
  const isScrolling = maxHeightClass !== undefined;
  return (
    <div
      role="region"
      aria-label={caption}
      // A labelled, focusable region is how a keyboard scrolls a wide table (WCAG 2.1.1).
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className={`scroll-fade focus-ring w-full max-w-full overflow-x-auto rounded-md [contain:inline-size] ${
        isScrolling ? `overflow-y-auto ${maxHeightClass}` : ""
      }`}
    >
      <table className="w-full border-collapse text-sm">
        <caption className={isCaptionShown ? "pb-2 text-left text-sm font-medium" : "sr-only"}>
          {caption}
        </caption>
        <thead
          className={
            isScrolling ? "sticky top-0 z-[1] bg-surface shadow-[0_1px_0_var(--border)]" : ""
          }
        >
          <tr>{head}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** A column header. Pass `label` instead of children for a column without visible text. */
export function HeaderCell({
  children,
  align = "start",
  label,
}: {
  children?: ReactNode;
  align?: CellAlign;
  label?: string;
}) {
  return (
    <th scope="col" className={`${HEADER_CLASS} ${ALIGN_CLASS[align]}`}>
      {label === undefined ? children : <span className="sr-only">{label}</span>}
    </th>
  );
}

/** The direction a sortable header moves to when pressed: none, then ascending, then descending. */
export function nextSortDirection(direction: SortDirection): SortDirection {
  switch (direction) {
    case "none":
      return "ascending";
    case "ascending":
      return "descending";
    case "descending":
      return "ascending";
    default: {
      const unknown: never = direction;
      return unknown;
    }
  }
}

const SORT_ARROW: Record<SortDirection, string> = {
  ascending: "↑",
  descending: "↓",
  none: "↕",
};

/**
 * A column header that sorts. The header states the current order with `aria-sort`; the button
 * inside sorts, and the arrow beside the label shows the order (a faint double arrow when the
 * column is not the sorted one).
 */
export function SortableHeader({
  children,
  align = "start",
  direction,
  onSort,
}: {
  children: ReactNode;
  align?: CellAlign;
  direction: SortDirection;
  onSort: (next: SortDirection) => void;
}) {
  const isSorted = direction !== "none";
  return (
    <th scope="col" aria-sort={direction} className={`${HEADER_CLASS} ${ALIGN_CLASS[align]}`}>
      <button
        type="button"
        onClick={() => {
          onSort(nextSortDirection(direction));
        }}
        className={`focus-ring -mx-1 inline-flex items-center gap-1 rounded-sm px-1 hover:text-text coarse:min-h-tap ${
          align === "end" ? "flex-row-reverse" : ""
        } ${isSorted ? "text-text" : ""}`}
      >
        {children}
        <span aria-hidden="true" className={isSorted ? "" : "text-subtle"}>
          {SORT_ARROW[direction]}
        </span>
      </button>
    </th>
  );
}

/** A body row: 40 px tall, divided from the one above, highlighted under the pointer. */
export function Row({
  children,
  isTopAligned = false,
}: {
  children: ReactNode;
  isTopAligned?: boolean;
}) {
  return (
    <tr
      className={`h-10 border-t border-border hover:bg-surface-2 ${
        isTopAligned ? "align-top" : "align-middle"
      }`}
    >
      {children}
    </tr>
  );
}

/** The cell that names its row (the first column, usually). */
export function RowHeader({
  children,
  isEmphasized = true,
}: {
  children: ReactNode;
  isEmphasized?: boolean;
}) {
  return (
    <th
      scope="row"
      className={`${CELL_CLASS} text-left ${isEmphasized ? "font-medium" : "font-normal"}`}
    >
      {children}
    </th>
  );
}

/** A data cell; `align="end"` for numbers (right-aligned, tabular figures). */
export function Cell({
  children,
  align = "start",
  isMuted = false,
}: {
  children?: ReactNode;
  align?: CellAlign;
  isMuted?: boolean;
}) {
  return (
    <td className={`${CELL_CLASS} ${ALIGN_CLASS[align]} ${isMuted ? "text-muted" : ""}`}>
      {children}
    </td>
  );
}

/**
 * Placeholder rows while the data loads, inside the real header, so the columns keep their widths
 * when the rows arrive. Hidden from assistive technology; announce loading beside the table.
 */
export function LoadingRows({ columns, rows = 3 }: { columns: number; rows?: number }) {
  const cells = Array.from({ length: columns }, (_, index) => index);
  return Array.from({ length: rows }, (_, row) => (
    <tr key={row} aria-hidden="true" className="h-10 border-t border-border">
      {cells.map((cell) => (
        <td key={cell} className={CELL_CLASS}>
          <Skeleton className="h-4 w-full" />
        </td>
      ))}
    </tr>
  ));
}
