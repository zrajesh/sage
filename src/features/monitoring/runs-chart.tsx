/**
 * Runs per day chart (design 04 section 19; design 05: every chart has a table alternative). Stacked
 * bars of finished runs by how they ended, drawn with plain elements so it needs no script and
 * follows the theme; the table under "Show as table" carries the same numbers for assistive
 * technology, so the bars themselves are hidden from it. Public: RunsChart.
 */
import type { DailyRunCounts } from "@/contracts/monitoring";
import { Card } from "@/components/ui/surface";

const SERIES = [
  { key: "completed", label: "Completed", fill: "bg-success" },
  { key: "failed", label: "Failed", fill: "bg-danger" },
  { key: "cancelled", label: "Cancelled", fill: "bg-subtle" },
] as const;

const dayFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const dayText = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));

function totalOf({ completed, failed, cancelled }: DailyRunCounts): number {
  return completed + failed + cancelled;
}

function Bar({ entry, max }: { entry: DailyRunCounts; max: number }) {
  return (
    <div className="flex h-full min-w-0 flex-1 flex-col-reverse">
      {SERIES.map(({ key, fill }) => {
        const value = entry[key];
        return value === 0 ? null : (
          <div key={key} className={fill} style={{ height: `${String((value / max) * 100)}%` }} />
        );
      })}
    </div>
  );
}

function RunsTable({ days }: { days: readonly DailyRunCounts[] }) {
  return (
    <table className="mt-2 w-full text-left text-sm tabular-nums">
      <caption className="sr-only">Finished runs per day</caption>
      <thead className="text-muted">
        <tr>
          <th scope="col" className="py-1 pr-3 font-medium">
            Day
          </th>
          {SERIES.map(({ key, label }) => (
            <th key={key} scope="col" className="py-1 pr-3 font-medium">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {days.map((entry) => {
          const { day } = entry;
          return (
            <tr key={day} className="border-t border-border">
              <th scope="row" className="py-1 pr-3 font-normal">
                {dayText(day)}
              </th>
              {SERIES.map(({ key }) => (
                <td key={key} className="py-1 pr-3">
                  {entry[key]}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function RunsChart({ days }: { days: readonly DailyRunCounts[] }) {
  const totals = days.map(totalOf);
  const finished = totals.reduce((sum, value) => sum + value, 0);
  const failed = days.reduce((sum, { failed: dayFailed }) => sum + dayFailed, 0);
  const max = Math.max(1, ...totals);
  const [first] = days;
  const last = days.at(-1);
  return (
    <Card
      title="Runs per day"
      description={`${String(finished)} finished in the last ${String(days.length)} days, ${String(failed)} failed.`}
    >
      <div aria-hidden="true">
        <div className="flex h-32 items-stretch gap-1 border-b border-border">
          {days.map((entry) => (
            <Bar key={entry.day} entry={entry} max={max} />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted">
          <span>{first === undefined ? "" : dayText(first.day)}</span>
          <span>{last === undefined ? "" : dayText(last.day)}</span>
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
        {SERIES.map(({ key, label, fill }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-2.5 rounded-sm ${fill}`} />
            {label}
          </li>
        ))}
      </ul>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-accent underline [@media(pointer:coarse)]:flex [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:items-center">
          Show as table
        </summary>
        <RunsTable days={days} />
      </details>
    </Card>
  );
}
