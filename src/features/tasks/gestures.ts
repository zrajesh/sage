/**
 * Touch gestures on task rows (design 06, section 4). Responsibility: decide what a finished touch
 * movement means, so the row component only tracks positions. Swipe right completes, swipe left
 * opens the row actions, and a press held still opens them too. Public: swipeOutcome,
 * isLongPressCancelled, SWIPE_DISTANCE, LONG_PRESS_MS.
 */
import { SWIPE_DISTANCE, swipeDirection } from "@/features/shell/swipe";

export { SWIPE_DISTANCE };
/** How long a still press lasts before it opens the row actions. */
export const LONG_PRESS_MS = 500;
/** Movement that turns a press into a scroll or swipe instead of a long press. */
const PRESS_SLOP = 10;

export type Swipe = "complete" | "more" | "none";

const OUTCOME = { right: "complete", left: "more", none: "none" } as const;

/** Scrolling the list never completes a task by accident (see swipeDirection). */
export function swipeOutcome(dx: number, dy: number): Swipe {
  return OUTCOME[swipeDirection(dx, dy)];
}

export function isLongPressCancelled(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > PRESS_SLOP;
}
