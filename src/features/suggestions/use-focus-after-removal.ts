/**
 * Focus after a list item is removed (WCAG 2.4.3; design 00 focus rules). Responsibility: when the
 * item the owner acted on disappears from a reloaded list, move focus to the item that took its
 * place (or the one before it), or to the list's empty message, instead of letting it fall to the
 * page body. Focus the owner has moved elsewhere meanwhile is left alone. Rows and the empty
 * message carry tabIndex -1. Public: useFocusAfterRemoval.
 */
import { useEffect, useRef } from "react";

/** Marks the element that takes focus when the list is empty after a removal. */
export const REMOVAL_FALLBACK = { "data-removal-fallback": "" } as const;

type Pending = { id: string; index: number };

function isFocusFree(container: HTMLElement): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || container.contains(active);
}

/**
 * `items` is the list as last loaded (a new array on each reload). Call `track(id)` when an action
 * on an item starts; after the next reload without it, focus moves as described above. A reload
 * that still holds the item ends the tracking.
 */
export function useFocusAfterRemoval(items: readonly { id: string }[] | undefined) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pending = useRef<Pending | null>(null);
  const latest = useRef(items);

  useEffect(() => {
    latest.current = items;
    const request = pending.current;
    const container = containerRef.current;
    if (request === null || items === undefined || container === null) return;
    pending.current = null;
    const { id: removedId, index } = request;
    if (items.some(({ id }) => id === removedId) || !isFocusFree(container)) return;
    const rows = [...container.querySelectorAll<HTMLElement>("ul[data-removal-list] > li")];
    // The row now in the removed one's place, else the last row; none left: the empty message.
    const target =
      rows.at(Math.min(index, rows.length - 1)) ??
      container.querySelector<HTMLElement>("[data-removal-fallback]");
    target?.focus();
  }, [items]);

  const track = (id: string) => {
    const index = latest.current?.findIndex((item) => item.id === id) ?? -1;
    pending.current = { id, index: Math.max(index, 0) };
  };
  return { containerRef, track };
}
