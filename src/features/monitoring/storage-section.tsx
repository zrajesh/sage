/**
 * Storage meters (design 04 section 19): the database, the files store and this month's workflow
 * events against the free plans, amber above 70% and red above 90% like the quota meters.
 * Render only. Public: StorageSection.
 */
import type { MonitoringSummary } from "@/contracts/monitoring";
import { quotaTone } from "@/components/ui/progress";
import { Card } from "@/components/ui/surface";
import { bytesText, percentText } from "./format";

const FILL = { accent: "bg-accent", warning: "bg-warning", danger: "bg-danger" } as const;
const { DateTimeFormat, NumberFormat } = Intl;
const dayFormat = new DateTimeFormat(undefined, { month: "short", day: "numeric" });
const eventFormat = new NumberFormat("en-US");

function Meter({
  name,
  used,
  limit,
  usedText,
  detail,
}: {
  name: string;
  used: number;
  limit: number;
  usedText: string;
  detail: string;
}) {
  const share = limit <= 0 ? 1 : Math.min(1, used / limit);
  return (
    <li className="flex min-w-0 flex-col gap-1">
      <p className="font-medium">{name}</p>
      <div
        role="progressbar"
        aria-label={`${name} used`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        aria-valuetext={`${usedText}, ${percentText(share)}`}
        className="h-1 w-full overflow-hidden rounded-full bg-surface-3"
      >
        <div
          className={`h-full rounded-full ${FILL[quotaTone(used, limit)]}`}
          style={{ width: `${String(share * 100)}%` }}
        />
      </div>
      <p className="text-sm break-words text-muted tabular-nums">
        {usedText} · {percentText(share)} · {detail}
      </p>
    </li>
  );
}

export function StorageSection({ storage }: { storage: MonitoringSummary["storage"] }) {
  const { database, files, workflowEvents } = storage;
  const { used: dbUsed, limit: dbLimit } = database;
  const { used: filesUsed, limit: filesLimit } = files;
  const { used: eventsUsed, limit: eventsLimit, resetsAt } = workflowEvents;
  return (
    <Card title="Storage" description="Use against the free plans.">
      <ul className="grid gap-4 md:grid-cols-3">
        <Meter
          name="Database"
          used={dbUsed}
          limit={dbLimit}
          usedText={`${bytesText(dbUsed)} of ${bytesText(dbLimit)}`}
          detail="all tables and indexes"
        />
        <Meter
          name="Files"
          used={filesUsed}
          limit={filesLimit}
          usedText={`${bytesText(filesUsed)} of ${bytesText(filesLimit)}`}
          detail="original uploads, every version"
        />
        <Meter
          name="Workflow events"
          used={eventsUsed}
          limit={eventsLimit}
          usedText={`${eventsUsed === 0 ? "" : "About "}${eventFormat.format(eventsUsed)} of ${eventFormat.format(eventsLimit)}`}
          detail={`estimated from background run steps · resets ${dayFormat.format(new Date(resetsAt))}`}
        />
      </ul>
    </Card>
  );
}
