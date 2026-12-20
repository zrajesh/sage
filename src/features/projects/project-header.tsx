"use client";
/**
 * Project detail header (design 04, section 8): name, status select, priority, dates and health,
 * with Delete behind a confirmation. Pause, Complete and Archive are the status select's choices.
 */
import dynamic from "next/dynamic";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/field";
import { PROJECT_STATUS_VALUES, type ProjectItem } from "@/contracts/projects";
import { useDayFormat } from "./use-day-format";
import { HealthPill } from "./health-pill";
import { statusLabel } from "./project-card";
import type { ProjectActions } from "./use-project";

// Loaded on first open so its code stays out of the route's first load (ADR-068).
const EditProjectDialog = dynamic(
  () => import("./edit-project-dialog").then((module) => module.EditProjectDialog),
  { ssr: false },
);

const STATUS_OPTIONS = PROJECT_STATUS_VALUES.map((value) => ({ value, label: statusLabel(value) }));

function datesOf(
  dates: { startDate: string | null; targetDate: string | null },
  formatDay: (isoDate: string) => string,
): string {
  const { startDate, targetDate } = dates;
  if (startDate === null && targetDate === null) return "No dates set";
  if (startDate === null) return `Target ${formatDay(targetDate ?? "")}`;
  if (targetDate === null) return `Started ${formatDay(startDate)}`;
  return `${formatDay(startDate)} to ${formatDay(targetDate)}`;
}

function ProjectDates(props: { startDate: string | null; targetDate: string | null }) {
  const formatDay = useDayFormat();
  return <span>{datesOf(props, formatDay)}</span>;
}

/** Status (changed in place), priority, health and dates under the project's name. */
function ProjectMeta(props: { project: ProjectItem; actions: ProjectActions }) {
  const { project, actions } = props;
  const { edit, isBusy } = actions;
  const { status, priority, startDate, targetDate, health } = project;
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
      <Select
        id="project-status"
        aria-label="Project status"
        value={status}
        options={STATUS_OPTIONS}
        disabled={isBusy}
        onChange={(next) => {
          void edit({ status: next });
        }}
      />
      <Badge tone={priority === "high" ? "danger" : "neutral"}>
        {`${priority.charAt(0).toUpperCase()}${priority.slice(1)} priority`}
      </Badge>
      <HealthPill health={health} />
      <ProjectDates startDate={startDate} targetDate={targetDate} />
    </div>
  );
}

export function ProjectHeader(props: {
  project: ProjectItem;
  actions: ProjectActions;
  onDeleted: () => void;
  extra?: React.ReactNode;
}) {
  const { project, actions, onDeleted, extra } = props;
  const { destroy } = actions;
  const { name } = project;
  const [isConfirming, setConfirming] = useState(false);
  // The dialog mounts on first open and then stays, as it did before it was loaded lazily.
  const [editing, setEditing] = useState<"never" | "open" | "closed">("never");
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 text-2xl font-semibold break-words">{name}</h1>
        <div className="flex flex-wrap gap-2">
          {extra}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setEditing("open");
            }}
          >
            Edit details
          </Button>
          <Button
            size="sm"
            variant="destructive-ghost"
            onClick={() => {
              setConfirming(true);
            }}
          >
            Delete
          </Button>
        </div>
      </div>
      <ProjectMeta project={project} actions={actions} />
      {editing === "never" ? null : (
        <EditProjectDialog
          project={project}
          actions={actions}
          open={editing === "open"}
          onClose={() => {
            setEditing("closed");
          }}
        />
      )}
      <ConfirmDialog
        open={isConfirming}
        title="Delete this project?"
        description="Its milestones, decisions, risks and activity are deleted. Linked memories and documents are kept."
        confirmLabel="Delete project"
        onClose={() => {
          setConfirming(false);
        }}
        onConfirm={() => {
          setConfirming(false);
          void destroy().then((isDeleted) => {
            if (isDeleted) onDeleted();
          });
        }}
      />
    </header>
  );
}
