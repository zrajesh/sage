"use client";
/**
 * Briefing page (design 04 section 3, "Open briefing"): the daily briefing or weekly review in full
 * at every width, with the same period switch, Regenerate and Generate now as on Home.
 * Public: BriefingScreen.
 */
import type { BriefingKind } from "@/contracts/briefings";
import { BriefingSection } from "./briefing-section";
import { useBriefing } from "./use-briefing";

/** `today` is the owner's local date, computed by the page in their time zone. */
export function BriefingScreen(props: { today: string; kind: BriefingKind }) {
  const { today, kind: initialKind } = props;
  const { view, reload, kind, setKind } = useBriefing(initialKind);
  return (
    <BriefingSection
      view={view}
      kind={kind}
      onKindChange={setKind}
      onRetry={() => void reload()}
      onChanged={reload}
      today={today}
      isFull
    />
  );
}
