/**
 * Sideways swipes on list rows (design 06, section 4). Responsibility: decide whether a finished
 * touch movement was a deliberate sideways swipe, so lists share one threshold and scrolling never
 * triggers a row action. Public: swipeDirection, SWIPE_DISTANCE, type SwipeDirection.
 */

/** How far a finger travels sideways before a swipe counts. */
export const SWIPE_DISTANCE = 72;

export type SwipeDirection = "right" | "left" | "none";

/** A swipe counts only when it is long enough and clearly sideways (twice as far across as down). */
export function swipeDirection(dx: number, dy: number): SwipeDirection {
  if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 2) return "none";
  return dx > 0 ? "right" : "left";
}
