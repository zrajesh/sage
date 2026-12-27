"use client";
/**
 * Count badges for the shell (design 03 sections 2 and 3, ADR-182). Responsibility: show a count
 * beside or on top of a destination's icon, with words for screen readers, and pulse once when
 * the count rises. Nothing shows for zero. Public: CountBadge, CountWords (the words alone, for
 * a badge over an icon that comes before the destination's name).
 */
import { useState } from "react";

/** Two digits fit the pill; anything more reads "99+". */
const shownCount = (count: number) => (count > 99 ? "99+" : String(count));

type CountBadgeProps = {
  count: number;
  /** What the number means, after the destination's name: "due today". */
  words: string;
  /**
   * Beside the label in a row, over the corner of an icon (bottom bar, top bar), or as a dot
   * without the number where even two digits do not fit (the 56 px rail).
   */
  place: "row" | "corner" | "dot";
  tone?: "neutral" | "danger" | "accent";
  /** False when CountWords says it after the name instead. */
  isSpoken?: boolean;
};

const TONES = {
  neutral: "bg-surface-2 text-muted",
  danger: "bg-danger-soft text-danger-soft-fg",
  accent: "bg-accent text-accent-fg",
} as const;

const DOTS = { neutral: "bg-muted", danger: "bg-danger", accent: "bg-accent" } as const;

/** How many times the count has gone up while shown: a new key replays the pulse. */
function useRises(count: number): number {
  const [{ count: seenCount, rises }, setSeen] = useState({ count, rises: 0 });
  if (seenCount !== count) {
    setSeen({ count, rises: count > seenCount ? rises + 1 : rises });
  }
  return rises;
}

/** The count for screen readers only. */
export function CountWords({ count, words }: { count: number; words: string }) {
  return count > 0 ? <span className="sr-only">{`, ${count} ${words}`}</span> : null;
}

export function CountBadge(props: CountBadgeProps) {
  const { count, words, place, tone = "neutral", isSpoken = true } = props;
  const rises = useRises(count);
  if (count <= 0) return null;
  const pulse = rises > 0 ? "animate-badge-pulse" : "";
  if (place === "dot") {
    return (
      <span
        key={rises}
        className={`pointer-events-none absolute -top-0.5 -right-0.5 size-2 rounded-full border border-bg ${DOTS[tone]} ${pulse}`}
      >
        {isSpoken ? <CountWords count={count} words={words} /> : null}
      </span>
    );
  }
  const spot =
    place === "row" ? "ml-auto" : "pointer-events-none absolute -top-1 -right-1 border border-bg";
  return (
    <span
      key={rises}
      className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-medium tabular-nums ${TONES[tone]} ${spot} ${pulse}`}
    >
      <span aria-hidden="true">{shownCount(count)}</span>
      {isSpoken ? <CountWords count={count} words={words} /> : null}
    </span>
  );
}
