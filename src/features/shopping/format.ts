/**
 * Shopping research wording (design 04, section 13a). Responsibility: the estimate line shown before
 * a run starts, the text for the step a run is on, the budget read from the form, and short labels
 * for availability and check times. Public: estimateLine, stepText, isRunning, progressAnnouncement, parseBudget,
 * availabilityText, checkedText, splitList.
 */
import type { ComparedProduct, ShoppingEstimate, ShoppingView } from "@/contracts/shopping";

/** "About 74,000 tokens at most · 2 search credits · up to 12 pages read". */
export function estimateLine({ tokens, searchCredits, pages }: ShoppingEstimate): string {
  const credits = `${searchCredits.toLocaleString("en")} search credit${searchCredits === 1 ? "" : "s"}`;
  return `About ${tokens.toLocaleString("en")} tokens at most · ${credits} · up to ${pages.toLocaleString("en")} pages read`;
}

const STEP_TEXT: Readonly<Record<string, string>> = {
  criteria: "Reading what you want",
  search: "Searching stores and reviews",
  read: "Reading store and review pages",
  done: "Saving the comparison to Knowledge",
};

export function stepText(run: Pick<ShoppingView, "step" | "pagesRead" | "pagesFound">): string {
  const { step, pagesRead, pagesFound } = run;
  const base = STEP_TEXT[step] ?? "Working";
  return step === "read" ? `${base} (${String(pagesRead)} of ${String(pagesFound)})` : base;
}

export function isRunning({ status }: Pick<ShoppingView, "status">): boolean {
  return status === "queued" || status === "running" || status === "awaiting_quota";
}

const ENDED_TEXT: Readonly<Record<string, string>> = {
  done: "Comparison finished",
  needs_input: "Sage needs more detail",
  failed: "Shopping research stopped",
};

/** What the live region says: the current step while running, then how the run ended
 * (F12). A cancel is announced by its own toast, so it is not said twice. */
export function progressAnnouncement(
  run: Pick<ShoppingView, "status" | "step" | "pagesRead" | "pagesFound">,
): string {
  return isRunning(run) ? stepText(run) : (ENDED_TEXT[run.status] ?? "");
}

/**
 * The budget field: digits with optional grouping commas, in rupees. Empty means no budget;
 * undefined means the text is not an amount.
 */
export function parseBudget(text: string): { max: number } | null | undefined {
  const trimmed = text.trim().replace(/^₹\s*/, "");
  if (trimmed === "") return null;
  if (!/^\d[\d,]*(\.\d{1,2})?$/.test(trimmed)) return undefined;
  const max = Number(trimmed.replaceAll(",", ""));
  return max > 0 && max <= 100_000_000 ? { max } : undefined;
}

/** Comma-separated words from a form field, trimmed, without empties or repeats. */
export function splitList(text: string): string[] {
  const items = text
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
  return [...new Set(items)];
}

const AVAILABILITY: Readonly<Record<ComparedProduct["listings"][number]["availability"], string>> =
  {
    in_stock: "In stock",
    out_of_stock: "Out of stock",
    preorder: "Pre-order",
    unknown: "Stock not stated",
  };

export function availabilityText(
  availability: ComparedProduct["listings"][number]["availability"],
): string {
  return AVAILABILITY[availability];
}

/** "checked 6 Dec, 09:00" in the viewer's time zone. */
export function checkedText(iso: string): string {
  const when = new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `checked ${when}`;
}
