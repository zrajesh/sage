/**
 * One document in the knowledge list (design 04, section 11): title, type, status with reason,
 * size and date. Status is never colour alone: each carries a label and a mark.
 */
import { useState } from "react";
import Link from "next/link";
import { isRetryable, type DocumentItem } from "@/contracts/knowledge";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/features/shell/use-hydrated";

const STATUS: Record<DocumentItem["status"], { label: string; tone: BadgeTone; mark: string }> = {
  queued: { label: "Queued", tone: "neutral", mark: "○" },
  processing: { label: "Processing", tone: "info", mark: "●" },
  ready: { label: "Ready", tone: "success", mark: "✓" },
  failed: { label: "Failed", tone: "danger", mark: "✕" },
  unsupported: { label: "Unsupported", tone: "warning", mark: "!" },
};

const TYPE_LABEL: Record<string, string> = {
  "application/pdf": "PDF",
  "text/markdown": "Markdown",
  "text/plain": "Text",
  "text/html": "Web page",
};

function sizeLabel(bytes: number | null): string {
  if (bytes === null) return "–";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const DATE = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function DocumentRow(props: {
  item: DocumentItem;
  isBusy: boolean;
  onRetry: (item: DocumentItem) => void;
  onDelete: (item: DocumentItem) => void;
}) {
  const { item, isBusy, onRetry, onDelete } = props;
  // Read once when the row mounts: render stays pure, and the list reloads after every change.
  const [shownAt] = useState(() => Date.now());
  // The date follows the browser's locale and time zone, so it appears once the page is interactive.
  const isHydrated = useHydrated();
  const { id, title, status, statusReason, mediaType, byteSize, createdAt, source } = item;
  const { version, isSensitive } = item;
  const { label, tone, mark } = STATUS[status];
  const type = isSensitive
    ? "Chat export"
    : mediaType === null
      ? source === "url"
        ? "Web page"
        : "File"
      : (TYPE_LABEL[mediaType] ?? "File");
  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium">
          {status === "ready" ? (
            <Link href={`/knowledge/${id}`} className="hover:underline">
              {title}
            </Link>
          ) : (
            title
          )}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <Badge tone={tone}>
            <span aria-hidden="true" className="mr-1">
              {mark}
            </span>
            {label}
          </Badge>
          {isSensitive ? <Badge tone="accent">Sensitive</Badge> : null}
          <span>{type}</span>
          <span>{sizeLabel(byteSize)}</span>
          {version > 1 ? <span>Version {version}</span> : null}
          <time dateTime={createdAt}>{isHydrated ? DATE.format(new Date(createdAt)) : ""}</time>
        </p>
        {statusReason === null ? null : <p className="mt-1 text-sm text-muted">{statusReason}</p>}
      </div>
      <div className="flex shrink-0 gap-2">
        {isRetryable(item, shownAt) ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={isBusy}
            aria-label={`Retry ${title}`}
            onClick={() => {
              onRetry(item);
            }}
          >
            Retry
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="destructive-ghost"
          disabled={isBusy}
          aria-label={`Delete ${title}`}
          onClick={() => {
            onDelete(item);
          }}
        >
          Delete
        </Button>
      </div>
    </li>
  );
}
