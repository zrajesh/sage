"use client";
/**
 * Tool call block (design 02): a collapsible row inside a reply with the tool's icon, its name in
 * mono, the target, a status pill and the duration; expanded, the result summary and a link to the
 * record it made. Results from outside content are labelled. Public: ToolBlocks.
 */
import Link from "next/link";
import { useId, useState } from "react";
import type { ToolBlock } from "@/contracts/chat";
import { StatusPill, type RunStatus } from "@/components/ui/badge";
import { Icon } from "@/features/shell/icon";

const PILL: Record<ToolBlock["status"], RunStatus> = {
  succeeded: "completed",
  failed: "failed",
  refused: "cancelled",
  needs_approval: "waiting_approval",
};

const seconds = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

function ToolBlockRow({ block }: { block: ToolBlock }) {
  const { toolId, status, target, summary, durationMs, isExternal, link } = block;
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();
  return (
    <li className="rounded-md border border-border bg-surface">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        className="flex min-h-9 coarse:min-h-tap w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm"
        onClick={() => {
          setIsOpen((open) => !open);
        }}
      >
        <span aria-hidden="true" className="text-muted">
          <Icon name="tasks" size={16} />
        </span>
        <span className="font-mono text-xs">{toolId}</span>
        <span className="min-w-0 flex-1 truncate text-muted">{target ?? ""}</span>
        <StatusPill status={PILL[status]} />
        <span className="hidden text-xs text-subtle sm:inline">{seconds(durationMs)}</span>
      </button>
      <div id={panelId} hidden={!isOpen} className="border-t border-border px-3 py-2 text-sm">
        {isExternal ? <p className="text-xs text-muted">From external content</p> : null}
        <p className="whitespace-pre-wrap break-words">{summary}</p>
        {link === null ? null : (
          <Link
            href={`/tasks/${link.id}`}
            className="mt-1 inline-flex coarse:min-h-tap items-center text-accent underline-offset-2 hover:underline"
          >
            Open task
          </Link>
        )}
      </div>
    </li>
  );
}

export function ToolBlocks({ blocks }: { blocks: readonly ToolBlock[] }) {
  if (blocks.length === 0) return null;
  return (
    <ul aria-label="Tool calls" className="mb-2 flex w-full max-w-[85%] flex-col gap-1">
      {blocks.map((block, index) => (
        <ToolBlockRow key={`${block.toolId}-${String(index)}`} block={block} />
      ))}
    </ul>
  );
}
