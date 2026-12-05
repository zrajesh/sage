/**
 * Document view header (design 04, section 12): back link, title and actions: Summarize, Ask about
 * this, Details, Move, Re-index, Download original and Delete. The download is a plain link to the authorized original route.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAskAbout } from "./use-ask-about";

type HeaderProps = {
  id: string;
  title: string;
  /** A chat export (MSG-2): labelled so the owner knows models read it as sensitive data. */
  isSensitive: boolean;
  /** The outline button, shown where the outline panel does not fit. */
  outline: ReactNode;
  isReindexing: boolean;
  isSummarizing: boolean;
  onSummarize: () => void;
  onDetails: () => void;
  onMove: () => void;
  onReindex: () => void;
  onDelete: () => void;
};

const LINK_BUTTON =
  "inline-flex h-7 items-center rounded-md px-2.5 text-sm font-medium text-text hover:bg-surface-2 [@media(pointer:coarse)]:min-h-[44px]";

export function DocumentHeader(props: HeaderProps) {
  const { id, title, isSensitive, outline, isReindexing, isSummarizing } = props;
  const { onSummarize, onDetails, onMove, onReindex, onDelete } = props;
  const { ask, isStarting } = useAskAbout(id);
  return (
    <header className="flex flex-col gap-3">
      <Link href="/knowledge" className="text-sm text-accent hover:underline">
        ← Knowledge
      </Link>
      <h1 className="min-w-0 break-words text-2xl font-semibold">{title}</h1>
      {isSensitive ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <Badge tone="accent">Sensitive</Badge>
          Chat export. Only model providers allowed for sensitive data read it.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {outline}
        <Button size="sm" variant="secondary" loading={isSummarizing} onClick={onSummarize}>
          Summarize
        </Button>
        <Button
          size="sm"
          variant="secondary"
          loading={isStarting}
          onClick={() => {
            void ask();
          }}
        >
          Ask about this
        </Button>
        <Button size="sm" variant="secondary" onClick={onDetails}>
          Details
        </Button>
        <Button size="sm" variant="ghost" onClick={onMove}>
          Move
        </Button>
        <Button size="sm" variant="ghost" loading={isReindexing} onClick={onReindex}>
          Re-index
        </Button>
        <a href={`/api/v1/knowledge/documents/${id}/original`} download className={LINK_BUTTON}>
          Download original
        </a>
        <Button size="sm" variant="destructive-ghost" onClick={onDelete}>
          Delete
        </Button>
      </div>
    </header>
  );
}
