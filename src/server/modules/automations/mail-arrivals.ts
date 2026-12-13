/**
 * Important mail triggers (AUT-1, ADR-113, ADR-117). Responsibility: which automations follow
 * important mail, which arrivals start their runs, and the estimate. Important mail is a message
 * from a person that waits for the owner's reply (the needs-reply rule, ADR-058). Pure: the mailbox
 * is read by the caller outside any transaction (mail-reader.ts) and handed in as arrival instants;
 * no message text reaches this module or the action.
 * Public: MailArrivals, MAIL_WINDOW_DAYS, MAIL_RUNS_CAP, isMailTrigger, newArrivals,
 * mailRunsPerMonth.
 */
import type { AutomationTrigger, EventTrigger } from "@/contracts/automations";

/** Arrival instants of important mail, or "unavailable" when Gmail was not read. */
export type MailArrivals = readonly Date[] | "unavailable";

/** How far back the mailbox is read: the needs-reply window. */
export const MAIL_WINDOW_DAYS = 14;

/** One an hour for 30 days: the estimate when Gmail cannot be read (ADR-113 point 4). */
export const MAIL_RUNS_CAP = 720;

const HOUR_MS = 3_600_000;
const MONTH_DAYS = 30;

export function isMailTrigger(
  trigger: AutomationTrigger,
): trigger is EventTrigger & { event: "important_mail" } {
  return "event" in trigger && trigger.event === "important_mail";
}

/** The arrivals an automation runs for: those at or after it was last changed or switched on. */
export function newArrivals(arrivals: readonly Date[], since: Date): Date[] {
  return arrivals.filter((at) => at.getTime() >= since.getTime());
}

/**
 * Runs expected in 30 days: the hours that had important mail in the window, scaled to 30 days and
 * capped at one an hour; the cap when Gmail could not be read.
 */
export function mailRunsPerMonth(arrivals: MailArrivals): number {
  if (arrivals === "unavailable") return MAIL_RUNS_CAP;
  const hours = new Set(arrivals.map((at) => Math.floor(at.getTime() / HOUR_MS))).size;
  return Math.min(Math.ceil((hours * MONTH_DAYS) / MAIL_WINDOW_DAYS), MAIL_RUNS_CAP);
}
