"use client";
/** Memory tab (design 04, section 8): what Sage remembers about this project. */
import Link from "next/link";
import { useCallback } from "react";
import { Badge } from "@/components/ui/badge";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { fetchProjectMemories } from "./api";
import { NoneYet, TabSection } from "./item-list";

export function MemoryTab({ projectId }: { projectId: string }) {
  const load = useCallback(() => fetchProjectMemories(projectId), [projectId]);
  const { view, reload } = useLoad(load);
  return (
    <TabSection
      title="Memory"
      action={
        <Link
          href="/memory/review"
          className="inline-flex min-h-8 coarse:min-h-tap items-center rounded-sm px-2 text-sm font-medium text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-ring"
        >
          Review candidates
        </Link>
      }
    >
      <LoadView view={view} what="project memories" onRetry={() => void reload()}>
        {(items) =>
          items.length === 0 ? (
            <NoneYet>Sage has no memories linked to this project yet.</NoneYet>
          ) : (
            <ul aria-label="Project memories">
              {items.map(({ id, content, memoryType }) => (
                <li
                  key={id}
                  className="flex items-start justify-between gap-3 border-b border-border py-2 last:border-b-0"
                >
                  <span className="min-w-0 break-words whitespace-pre-wrap">{content}</span>
                  <Badge>{memoryType}</Badge>
                </li>
              ))}
            </ul>
          )
        }
      </LoadView>
    </TabSection>
  );
}
