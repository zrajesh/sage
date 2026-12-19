/**
 * The latest briefing of the chosen kind, for Home and the briefing page. Public: useBriefing,
 * viewForKind.
 * After a switch between "Today" and "This week", the other period's briefing is never shown under
 * the new title: until the new one loads the card shows loading, and a failed load shows the
 * failure (F4).
 */
import { useCallback, useState } from "react";
import type { BriefingKind } from "@/contracts/briefings";
import { useInitialLoad, type LoadView } from "@/features/shell/use-load";
import { fetchLatestBriefing, type LatestBriefing } from "./briefing-api";

type KindBriefing = LatestBriefing & { forKind: BriefingKind };

/** The view for `kind`: a loaded value of another kind counts as not loaded yet, or as failed. */
export function viewForKind(
  view: LoadView<KindBriefing>,
  kind: BriefingKind,
): LoadView<KindBriefing> {
  if (view.kind !== "loaded") return view;
  const { value, failure } = view;
  if (value.forKind === kind) return view;
  return failure === null ? { kind: "loading" } : { kind: "failed", failure };
}

/** `initial` is the page's server-loaded briefing of `initialKind`, when it has one. */
export function useBriefing(initialKind: BriefingKind, initial?: LatestBriefing) {
  const [kind, setKind] = useState(initialKind);
  const load = useCallback(async () => {
    const result = await fetchLatestBriefing(kind);
    if (result.kind !== "loaded") return result;
    const { value } = result;
    return { ...result, value: { ...value, forKind: kind } };
  }, [kind]);
  const served = initial === undefined ? undefined : { ...initial, forKind: initialKind };
  const { view, ...rest } = useInitialLoad(load, served);
  return { kind, setKind, view: viewForKind(view, kind), ...rest };
}
