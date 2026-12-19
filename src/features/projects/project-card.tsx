/**
 * Project card (design 04, section 7): name, objective, health, milestone progress, next
 * milestone date, open task count and last activity. The whole card opens the project.
 */
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ProgressBar } from "@/components/ui/progress";
import type { ProjectItem } from "@/contracts/projects";
import { useHydrated } from "@/features/shell/use-hydrated";
import { formatAgo, formatDay } from "./format";
import { HealthPill } from "./health-pill";

const STATUS_LABELS: Record<ProjectItem["status"], string> = {
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  archived: "Archived",
};

export function statusLabel(status: ProjectItem["status"]): string {
  return STATUS_LABELS[status];
}

function MilestoneLine({ milestones }: { milestones: ProjectItem["milestones"] }) {
  const { total, completed, nextDueDate } = milestones;
  // Dates follow the browser's locale, so they appear once the page is interactive.
  const isHydrated = useHydrated();
  if (total === 0) return <p className="text-sm text-muted">No milestones yet</p>;
  return (
    <div className="flex flex-col gap-1">
      <ProgressBar value={completed} max={total} label="Milestones completed" />
      <p className="text-sm text-muted">
        {completed} of {total} milestones
        {nextDueDate === null || !isHydrated ? "" : ` · next due ${formatDay(nextDueDate)}`}
      </p>
    </div>
  );
}

export function ProjectCard({ project }: { project: ProjectItem }) {
  const { id, name, objective, status, health, milestones, openTaskCount, lastActivityAt } =
    project;
  const isHydrated = useHydrated();
  return (
    <li className="flex">
      <Link
        href={`/projects/${id}`}
        className="flex w-full flex-col gap-3 rounded-md border border-border bg-surface p-4 hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring"
      >
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 text-base font-semibold break-words">{name}</h2>
          <HealthPill health={health} />
        </div>
        <p className="line-clamp-2 min-h-[2lh] text-sm text-muted">
          {objective === "" ? "No objective yet" : objective}
        </p>
        <MilestoneLine milestones={milestones} />
        <p className="text-sm text-muted">
          {openTaskCount === 0
            ? "No open tasks"
            : `${String(openTaskCount)} open ${openTaskCount === 1 ? "task" : "tasks"}`}
        </p>
        <p className="mt-auto flex items-center gap-2 text-sm text-muted">
          {status === "active" ? null : <Badge>{statusLabel(status)}</Badge>}
          {isHydrated ? `Last activity ${formatAgo(lastActivityAt)}` : "Last activity"}
        </p>
      </Link>
    </li>
  );
}
