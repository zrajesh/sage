/**
 * Model time and tokens per tier (design 04 section 19: latency percentiles, tokens by tier; design 05:
 * every chart has a table alternative). Horizontal bars drawn with plain elements, so they need no
 * script and follow the theme; each bar carries its value as text, and the table under "Show as table"
 * holds the same numbers for assistive technology, so the bars are hidden from it.
 * Public: LatencyChart, TokensChart.
 */
import type { TierUse } from "@/contracts/monitoring";
import { Card } from "@/components/ui/surface";
import { countText, durationText } from "./format";
import { TableToggle } from "./table-toggle";

const PERCENTILES = [
  { key: "p50Ms", label: "Median", fill: "bg-accent" },
  { key: "p90Ms", label: "90th percentile", fill: "bg-info" },
  { key: "p99Ms", label: "99th percentile", fill: "bg-subtle" },
] as const;

const TOKEN_SERIES = [
  { key: "inputTokens", label: "Read", fill: "bg-accent" },
  { key: "outputTokens", label: "Written", fill: "bg-info" },
] as const;

const tierLabel = (tier: string) => `${tier.charAt(0).toUpperCase()}${tier.slice(1)}`;
const callsText = (calls: number) => (calls === 1 ? "1 call" : `${countText(calls)} calls`);
const widthOf = (value: number, max: number) => ({ width: `${String((value / max) * 100)}%` });

function Legend({ items }: { items: readonly { key: string; label: string; fill: string }[] }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
      {items.map(({ key, label, fill }) => (
        <li key={key} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`size-2.5 rounded-sm ${fill}`} />
          {label}
        </li>
      ))}
    </ul>
  );
}

function TierTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: readonly string[];
  rows: readonly { tier: string; cells: readonly string[] }[];
}) {
  return (
    <table className="mt-2 w-full text-left text-sm tabular-nums">
      <caption className="sr-only">{caption}</caption>
      <thead className="text-muted">
        <tr>
          {["Tier", ...columns].map((column) => (
            <th key={column} scope="col" className="py-1 pr-3 font-medium">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ tier, cells }) => (
          <tr key={tier} className="border-t border-border">
            <th scope="row" className="py-1 pr-3 font-normal">
              {tierLabel(tier)}
            </th>
            {cells.map((cell, index) => (
              <td key={columns[index]} className="py-1 pr-3">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LatencyBars({ use, max }: { use: TierUse; max: number }) {
  const { tier, calls } = use;
  return (
    <li className="flex flex-col gap-1">
      <p className="text-sm">
        <span className="font-medium">{tierLabel(tier)}</span>{" "}
        <span className="text-muted">· {callsText(calls)}</span>
      </p>
      {PERCENTILES.map(({ key, fill }) => {
        const value = use[key];
        return value === null ? null : (
          <div key={key} className="flex items-center gap-2">
            <div className="h-2 min-w-0 flex-1 rounded-sm bg-surface-2">
              <div className={`h-full rounded-sm ${fill}`} style={widthOf(value, max)} />
            </div>
            <span className="w-14 shrink-0 text-right text-xs text-muted tabular-nums">
              {durationText(value)}
            </span>
          </div>
        );
      })}
    </li>
  );
}

export function LatencyChart({ tiers }: { tiers: readonly TierUse[] }) {
  const timed = tiers.filter(({ calls, p50Ms }) => calls > 0 && p50Ms !== null);
  const max = Math.max(1, ...timed.map(({ p99Ms, p90Ms, p50Ms }) => p99Ms ?? p90Ms ?? p50Ms ?? 0));
  const optional = (value: number | null) =>
    value === null ? "Not recorded" : durationText(value);
  return (
    <Card
      title="Model time by tier"
      description={
        timed.length === 0
          ? "No timed model calls in the last 7 days."
          : "Median, 90th and 99th percentile of model time, last 7 days."
      }
    >
      {timed.length === 0 ? null : (
        <>
          <ul aria-hidden="true" className="flex flex-col gap-3">
            {timed.map((use) => (
              <LatencyBars key={use.tier} use={use} max={max} />
            ))}
          </ul>
          <Legend items={PERCENTILES} />
          <TableToggle>
            <TierTable
              caption="Model time by tier, last 7 days"
              columns={["Calls", ...PERCENTILES.map(({ label }) => label)]}
              rows={timed.map((use) => {
                const { tier, calls } = use;
                return {
                  tier,
                  cells: [countText(calls), ...PERCENTILES.map(({ key }) => optional(use[key]))],
                };
              })}
            />
          </TableToggle>
        </>
      )}
    </Card>
  );
}

function TokenBar({ use, max }: { use: TierUse; max: number }) {
  const { tier, inputTokens, outputTokens } = use;
  return (
    <li className="flex flex-col gap-1">
      <p className="flex justify-between gap-2 text-sm">
        <span className="font-medium">{tierLabel(tier)}</span>
        <span className="text-muted tabular-nums">{countText(inputTokens + outputTokens)}</span>
      </p>
      {/* The gap keeps the read and written segments apart without relying on colour alone. */}
      <div className="flex h-2 gap-0.5 rounded-sm bg-surface-2">
        {TOKEN_SERIES.map(({ key, fill }) => {
          const value = use[key];
          return value === 0 ? null : (
            <div
              key={key}
              className={`h-full first:rounded-l-sm last:rounded-r-sm ${fill}`}
              style={widthOf(value, max)}
            />
          );
        })}
      </div>
    </li>
  );
}

export function TokensChart({ tiers }: { tiers: readonly TierUse[] }) {
  const used = tiers.filter(({ inputTokens, outputTokens }) => inputTokens + outputTokens > 0);
  const total = used.reduce(
    (sum, { inputTokens, outputTokens }) => sum + inputTokens + outputTokens,
    0,
  );
  const max = Math.max(
    1,
    ...used.map(({ inputTokens, outputTokens }) => inputTokens + outputTokens),
  );
  return (
    <Card
      title="Tokens by tier"
      description={
        used.length === 0
          ? "No tokens used in the last 7 days."
          : `${countText(total)} tokens read and written in the last 7 days.`
      }
    >
      {used.length === 0 ? null : (
        <>
          <ul aria-hidden="true" className="flex flex-col gap-3">
            {used.map((use) => (
              <TokenBar key={use.tier} use={use} max={max} />
            ))}
          </ul>
          <Legend items={TOKEN_SERIES} />
          <TableToggle>
            <TierTable
              caption="Tokens by tier, last 7 days"
              columns={[...TOKEN_SERIES.map(({ label }) => label), "Calls"]}
              rows={used.map((use) => {
                const { tier, calls } = use;
                return {
                  tier,
                  cells: [...TOKEN_SERIES.map(({ key }) => countText(use[key])), countText(calls)],
                };
              })}
            />
          </TableToggle>
        </>
      )}
    </Card>
  );
}
