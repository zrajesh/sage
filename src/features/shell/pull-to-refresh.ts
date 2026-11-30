/**
 * Pull to refresh maths (design 06, section 4). Responsibility: turn how far a finger pulled down
 * from the top of the page into the indicator's height and whether letting go refreshes. The pull
 * is damped (half the finger distance) so it feels attached but resistant.
 * Public: pullProgress, PULL_THRESHOLD, PULL_MAX.
 */

/** Indicator height at which letting go refreshes. */
export const PULL_THRESHOLD = 56;
/** The indicator never grows past this height. */
export const PULL_MAX = 80;

export function pullProgress(fingerDistance: number): { height: number; isReady: boolean } {
  const height = Math.min(PULL_MAX, Math.max(0, fingerDistance / 2));
  return { height, isReady: height >= PULL_THRESHOLD };
}
