/**
 * Suggestion ranking (PRO-2; ADR-084). The most urgent first by weight, then the newest; among the
 * first three (what Home shows) no kind takes more than two places, so one noisy detector cannot
 * hide every other kind. Public: rankSuggestions, HOME_SLOTS.
 */
export const HOME_SLOTS = 3;
const MAX_PER_KIND_ON_HOME = 2;

type Rankable = { id: string; kind: string; weight: number; detectedAt: string };

function byUrgency(left: Rankable, right: Rankable): number {
  const { weight: leftWeight, detectedAt: leftAt, id: leftId } = left;
  const { weight: rightWeight, detectedAt: rightAt, id: rightId } = right;
  return rightWeight - leftWeight || rightAt.localeCompare(leftAt) || leftId.localeCompare(rightId);
}

export function rankSuggestions<T extends Rankable>(items: readonly T[]): T[] {
  const ordered = items.toSorted(byUrgency);
  const top: T[] = [];
  const later: T[] = [];
  const perKind = new Map<string, number>();
  for (const item of ordered) {
    const count = perKind.get(item.kind) ?? 0;
    if (top.length < HOME_SLOTS && count < MAX_PER_KIND_ON_HOME) {
      top.push(item);
      perKind.set(item.kind, count + 1);
    } else {
      later.push(item);
    }
  }
  return [...top, ...later];
}
