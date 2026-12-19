/** Project activity (design 04, section 8): a timeline written from real events, newest first. */
import type { ProjectDetail } from "@/contracts/projects";
import { useHydrated } from "@/features/shell/use-hydrated";
import { formatAgo } from "./format";
import { NoneYet } from "./item-list";

type Activity = ProjectDetail["activity"][number];

export function ActivityList(props: { items: readonly Activity[]; label: string }) {
  const { items, label } = props;
  // "3 days ago" follows the browser's clock and language, so it appears once interactive.
  const isHydrated = useHydrated();
  if (items.length === 0) return <NoneYet>No activity yet.</NoneYet>;
  return (
    <ol aria-label={label} className="flex flex-col">
      {items.map(({ id, summary, createdAt }) => (
        <li
          key={id}
          className="flex justify-between gap-3 border-b border-border py-2 last:border-b-0"
        >
          <span className="min-w-0 break-words">{summary}</span>
          <time dateTime={createdAt} className="shrink-0 text-sm text-muted">
            {isHydrated ? formatAgo(createdAt) : ""}
          </time>
        </li>
      ))}
    </ol>
  );
}
