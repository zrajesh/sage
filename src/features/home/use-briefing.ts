/** The latest briefing of the chosen kind, for Home and the briefing page. Public: useBriefing. */
import { useCallback, useState } from "react";
import type { BriefingKind } from "@/contracts/briefings";
import { useLoad } from "@/features/shell/use-load";
import { fetchLatestBriefing } from "./briefing-api";

export function useBriefing(initialKind: BriefingKind) {
  const [kind, setKind] = useState(initialKind);
  const load = useCallback(() => fetchLatestBriefing(kind), [kind]);
  return { kind, setKind, ...useLoad(load) };
}
