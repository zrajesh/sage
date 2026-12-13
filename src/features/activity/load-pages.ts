/**
 * Reloading a paged list without losing the pages the owner already opened: the first page, then
 * the following pages until at least `count` items are back (or the list ends). One failed page
 * fails the whole reload, so the screen keeps what it showed. Public: loadPagesUpTo.
 */
import type { LoadResult } from "@/features/shell/load-result";

type Page<Item> = { items: Item[]; nextCursor: string | null };

/** Guards against a server that keeps answering with a cursor (at most this many pages). */
const MAX_PAGES = 20;

export async function loadPagesUpTo<Item, P extends Page<Item>>(
  loadPage: (cursor: string | null) => Promise<LoadResult<P>>,
  count: number,
): Promise<LoadResult<P>> {
  const first = await loadPage(null);
  if (first.kind !== "loaded") return first;
  const { value } = first;
  let items = value.items;
  let { nextCursor } = value;
  for (let page = 1; page < MAX_PAGES && nextCursor !== null && items.length < count; page += 1) {
    const result = await loadPage(nextCursor);
    if (result.kind !== "loaded") return result;
    const { value: next } = result;
    items = [...items, ...next.items];
    ({ nextCursor } = next);
  }
  return { kind: "loaded", value: { ...value, items, nextCursor } };
}
