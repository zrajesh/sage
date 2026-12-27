"use client";
/**
 * The composer's project chip (design 04 section 5): shows the chat's project, or "No project",
 * and opens a popover to pick, clear or create one. The picker loads on first use.
 * Public: ComposerProjectChip.
 */
import dynamic from "next/dynamic";
import { Popover } from "@/components/ui/popover";
import type { ConversationDetail } from "@/contracts/chat";
import { useChatActions, type ChatChange } from "./chat-actions";

const ProjectPicker = dynamic(
  () => import("./project-picker").then((module) => module.ProjectPicker),
  { ssr: false, loading: () => <p className="px-2 py-1.5 text-sm text-muted">Loading projects</p> },
);

const noop = () => undefined;

type Props = {
  id: string;
  detail: Pick<ConversationDetail, "project" | "isArchived" | "isPinned">;
  isDisabled: boolean;
  /** Applies the saved move to the open chat and its list row. */
  onChange: (change: ChatChange) => void;
};

function FolderIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 shrink-0" fill="none">
      <path
        d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"
        stroke="currentColor"
        strokeWidth="1.3"
      />
    </svg>
  );
}

export function ComposerProjectChip({ id, detail, isDisabled, onChange }: Props) {
  const { project, isArchived, isPinned } = detail;
  const { move } = useChatActions({ id, isArchived, isPinned }, { onChange, onDeleted: noop });
  const name = project?.name ?? "No project";
  return (
    <Popover
      title="Chat project"
      side="above"
      isDisabled={isDisabled}
      triggerLabel={`Project: ${name}. Change project`}
      trigger={
        <>
          <FolderIcon />
          <span className="max-w-48 truncate">{name}</span>
        </>
      }
      triggerClassName="focus-ring inline-flex h-6 max-w-full items-center gap-1 rounded-sm bg-surface-2 px-2 text-xs font-medium text-muted hover:text-text disabled:opacity-50 coarse:min-h-tap"
    >
      {(close) => <ProjectPicker current={project} onMove={move} onDone={close} />}
    </Popover>
  );
}
