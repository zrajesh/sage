/**
 * Source chip (design 02, section 3). Responsibility: a small link to where a claim came from, with
 * an icon for the kind of source and a short title. Public: SourceChip, type SourceKind.
 * The chip is 20 px tall on pointer devices; on touch devices its hit area grows to 44 px (design 06).
 * Until the right panel exists (task 1.3) the chip opens the source on its own page.
 */
import Link from "next/link";

export type SourceKind =
  | "memory"
  | "document"
  | "email"
  | "page"
  | "repository"
  | "calendar"
  | "project"
  | "milestone"
  | "decision"
  | "risk"
  | "activity"
  | "task";

const PATHS: Readonly<Record<SourceKind, string>> = {
  memory: "M12 3a6 6 0 00-3 11v3h6v-3a6 6 0 00-3-11zM9 21h6",
  document: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  email: "M3 6h18v12H3zM3 6l9 7 9-7",
  page: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
  repository: "M6 3v18M6 7h9a3 3 0 010 6H6",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4m8-4v4",
  project: "M3 6h6l2 2h10v11H3z",
  milestone: "M5 21V4h11l-2 4 2 4H5",
  decision: "M5 12l5 5 9-10",
  risk: "M12 3l10 18H2zM12 10v4M12 17v.5",
  activity: "M3 12h4l3-8 4 16 3-8h4",
  task: "M4 4h16v16H4zM8 12l3 3 5-6",
};

const KIND_LABEL: Readonly<Record<SourceKind, string>> = {
  memory: "Memory",
  document: "Document",
  email: "Email",
  page: "Web page",
  repository: "Repository",
  calendar: "Calendar",
  project: "Project",
  milestone: "Milestone",
  decision: "Decision",
  risk: "Risk",
  activity: "Activity",
  task: "Task",
};

export function SourceChip(props: {
  kind: SourceKind;
  title: string;
  href: string;
  /** Citation number shown before the title, matching a [n] marker in the text. */
  number?: number;
  /** Extra location, such as a page number. */
  detail?: string;
  id?: string;
}) {
  const { kind, title, href, number, detail, id } = props;
  const isExternal = /^https?:\/\//iu.test(href);
  return (
    <Link
      id={id}
      href={href}
      {...(isExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="group inline-flex max-w-full items-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-[44px]"
    >
      <span className="inline-flex h-[20px] min-w-0 max-w-full items-center gap-1 rounded-sm bg-surface-2 px-1.5 text-xs text-muted group-hover:text-text">
        {number === undefined ? null : <span className="font-medium text-text">{number}</span>}
        <svg
          aria-hidden="true"
          width={12}
          height={12}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0"
        >
          <path d={PATHS[kind]} />
        </svg>
        <span className="sr-only">{KIND_LABEL[kind]}: </span>
        <span className="truncate">{title}</span>
        {detail === undefined ? null : <span className="shrink-0">· {detail}</span>}
        {isExternal ? <span className="sr-only"> (opens in a new tab)</span> : null}
      </span>
    </Link>
  );
}
