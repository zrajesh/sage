/**
 * Plain words for monitoring numbers. Responsibility: percentages, durations and the evaluation
 * run line, so the screen never shows a raw fraction or "null".
 * Public: percentText, durationText, countText, bytesText, evalRunText, EVAL_KIND_LABELS.
 */
import type { MonitoringSummary } from "@/contracts/monitoring";

const { DateTimeFormat, NumberFormat } = Intl;

type LatestRun = NonNullable<MonitoringSummary["evaluation"]["latestRun"]>;

export const EVAL_KIND_LABELS: Record<LatestRun["kind"], string> = {
  recorded: "Recorded evaluation",
  smoke: "Smoke evaluation",
  full: "Full evaluation",
};

/** A share from 0 to 1 as a whole percentage; a share just under 1 never rounds up to 100%. */
/**
 * Date formats in the owner's zone. The screen renders on the server, whose own zone is not the
 * owner's (design 05 section 6); an unknown zone falls back to UTC rather than failing the page.
 */
export function ownerDateFormats(timeZone: string) {
  const zone = isKnownZone(timeZone) ? timeZone : "UTC";
  const time = new DateTimeFormat(undefined, { timeStyle: "short", timeZone: zone });
  const dateTime = new DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: zone,
  });
  const day = new DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: zone });
  return {
    time: (iso: string) => time.format(new Date(iso)),
    dateTime: (iso: string) => dateTime.format(new Date(iso)),
    day: (iso: string) => day.format(new Date(iso)),
  };
}

function isKnownZone(timeZone: string): boolean {
  try {
    new DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

export type OwnerDateFormats = ReturnType<typeof ownerDateFormats>;

export function percentText(share: number): string {
  const percent = share * 100;
  const shown = share < 1 ? Math.min(99, Math.round(percent)) : 100;
  return `${String(share > 0 && shown === 0 ? "<1" : shown)}%`;
}

/** Milliseconds as "850 ms" or "2.4 s". */
export function durationText(ms: number): string {
  const rounded = Math.round(ms);
  if (rounded < 1000) return `${String(rounded)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

const countFormat = new NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** A count as "950", "12.3K" or "1.2M". */
export function countText(value: number): string {
  return countFormat.format(value);
}

const BYTE_UNITS = ["B", "KB", "MB", "GB"] as const;

/** Bytes in binary units as "512 B", "3.4 MB" or "1 GB". */
export function bytesText(bytes: number): string {
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = unit === 0 || value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${String(shown)} ${BYTE_UNITS[unit] ?? "GB"}`;
}

/** "Smoke evaluation, 20 cases · finished 7 Dec, 09:10", "… · running", "… · stopped early". */
export function evalRunText(run: LatestRun, format: (iso: string) => string): string {
  const { kind, status, startedAt, finishedAt, caseCount } = run;
  const cases = caseCount === 1 ? "1 case" : `${String(caseCount)} cases`;
  const head = `${EVAL_KIND_LABELS[kind]}, ${cases}`;
  switch (status) {
    case "running":
      return `${head} so far · started ${format(startedAt)}`;
    case "completed":
      return `${head} · finished ${format(finishedAt ?? startedAt)}`;
    case "failed":
      return `${head} · stopped early ${format(finishedAt ?? startedAt)}; its scores are not used`;
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}
