"use client";
/**
 * Day wording that is safe on server-rendered screens (ADR-146). Responsibility: give the
 * browser-locale wording of a calendar date once the page is interactive, and the date as written
 * (2027-03-12) before that, so the server's HTML and the first browser render match.
 * Public: useDayFormat.
 */
import { useHydrated } from "@/features/shell/use-hydrated";
import { formatDay } from "./format";

const asWritten = (isoDate: string) => isoDate;

export function useDayFormat(): (isoDate: string) => string {
  return useHydrated() ? formatDay : asWritten;
}
