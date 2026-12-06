/**
 * Briefings and weekly reviews (BRF-1 to BRF-4, ADR-073). Responsibility: gather the sources,
 * compose the briefing by fixed rules and keep one per owner, kind and period (generating again
 * replaces it); read the latest one back, checked against the contract.
 * Public: generateBriefing, latestOf, type BriefingDeps, type BriefingReaders.
 */
import { briefingContentSchema, type Briefing, type BriefingKind } from "@/contracts/briefings";
import type { Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { composeDaily } from "./daily";
import { latestBriefing, saveBriefing, type BriefingRow } from "./repository";
import { gatherDaily, gatherWeekly, type BriefingDeps } from "./sources";
import { composeWeekly } from "./weekly";

export type { BriefingDeps, BriefingReaders } from "./sources";

function viewOf(row: BriefingRow): Briefing {
  const { id, kind, generatedAt, content } = row;
  return {
    ...{ id, kind, generatedAt: generatedAt.toISOString() },
    content: briefingContentSchema.parse(content),
  };
}

async function compose(deps: BriefingDeps, kind: BriefingKind) {
  return kind === "daily"
    ? composeDaily(await gatherDaily(deps))
    : composeWeekly(await gatherWeekly(deps));
}

/** Gathers, composes and stores the briefing for the owner's current day or week. */
export async function generateBriefing(deps: BriefingDeps, kind: BriefingKind): Promise<Briefing> {
  const { db, userId, now } = deps;
  const content = await compose(deps, kind);
  const { from, to } = content;
  const row = await withOwner(db, userId, (tx) =>
    saveBriefing(tx, { userId, kind, from, to, content, generatedAt: now() }),
  );
  return viewOf(row);
}

/** The latest stored briefing of a kind, or null before the first one. */
export async function latestOf(tx: Tx, kind: BriefingKind): Promise<Briefing | null> {
  const row = await latestBriefing(tx, kind);
  return row === undefined ? null : viewOf(row);
}
