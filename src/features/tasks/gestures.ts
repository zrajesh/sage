/**
 * Touch gestures on task rows (design 06, section 4). Responsibility: decide what a finished touch
 * movement means, so the row component only tracks positions. Swipe right completes, swipe left
 * opens the row actions, and a press held still opens them too. Public: swipeOutcome,
 * isLongPressCancelled, SWIPE_DISTANCE, LONG_PRESS_MS.
 */

/** How far a finger travels sideways before a swipe counts. */
export const SWIPE_DISTANCE = 72;
/** How long a still press lasts before it opens the row actions. */
export const LONG_PRESS_MS = 500;
/** Movement that turns a press into a scroll or swipe instead of a long press. */
const PRESS_SLOP = 10;

export type Swipe = "complete" | "more" | "none";

/**
 * A swipe counts only when it is long enough and clearly sideways (twice as far across as down),
 * so scrolling the list never completes a task by accident.
 */
export function swipeOutcome(dx: number, dy: number): Swipe {
  if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 2) return "none";
  return dx > 0 ? "complete" : "more";
}

export function isLongPressCancelled(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > PRESS_SLOP;
}
