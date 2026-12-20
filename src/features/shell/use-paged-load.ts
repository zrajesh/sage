"use client";
/**
 * Cursor-paged screen data (architecture 02, cursor pagination; design 05, data states).
 * Responsibility: the first page through useLoad, and "Load more" pages appended only while they
 * still belong to what is shown: a page that answers after the filters changed, after a reload,
 * or after a newer Load more is dropped. Public: usePagedLoad, type Page.
 * The page loader must be a stable reference (useCallback); a new loader means new filters.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { LoadFailure, LoadResult } from "./load-result";
import { useInitialLoad } from "./use-load";

export type Page<Item> = { items: Item[]; nextCursor: string | null };

type MoreState = {
  /** The loader the state belongs to; state for an older loader (old filters) is not shown. */
  loader: unknown;
  failure: LoadFailure | null;
  isLoading: boolean;
};

/**
 * `initial` is the first page the server loaded for this loader (ADR-146), if any; `delayMs`
 * debounces the first page after the loader changes (typing in a search).
 */
export function usePagedLoad<Item, P extends Page<Item>>(
  loadPage: (cursor: string | null) => Promise<LoadResult<P>>,
  initial?: P,
  delayMs = 0,
) {
  const first = useCallback(async () => await loadPage(null), [loadPage]);
  const { view, reload: reloadFirst, update } = useInitialLoad<P>(first, initial, { delayMs });
  const idle: MoreState = { loader: loadPage, failure: null, isLoading: false };
  const [state, setState] = useState<MoreState>(idle);
  const shown = state.loader === loadPage ? state : idle;
  // Bumped whenever what is shown starts over or a newer page is asked for.
  const ticket = useRef(0);
  useEffect(() => {
    ticket.current += 1;
  }, [loadPage]);
  const reload = useCallback(async () => {
    ticket.current += 1;
    setState({ loader: loadPage, failure: null, isLoading: false });
    await reloadFirst();
  }, [loadPage, reloadFirst]);
  const more = useCallback(
    async (cursor: string) => {
      ticket.current += 1;
      const mine = ticket.current;
      setState({ loader: loadPage, failure: null, isLoading: true });
      const result = await loadPage(cursor);
      if (mine !== ticket.current) return;
      if (result.kind !== "loaded") {
        setState({ loader: loadPage, failure: result, isLoading: false });
        return;
      }
      setState({ loader: loadPage, failure: null, isLoading: false });
      const { value } = result;
      const { items: added, nextCursor } = value;
      update((page) => ({ ...page, items: [...page.items, ...added], nextCursor }));
    },
    [loadPage, update],
  );
  const { failure: moreFailure, isLoading: isLoadingMore } = shown;
  return { view, reload, more, moreFailure, isLoadingMore };
}
