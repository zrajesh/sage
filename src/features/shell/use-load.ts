"use client";
/**
 * Screen data loading (design 05, data states). Responsibility: turn a loader into one of the
 * states a data surface shows (loading, failed, loaded, refreshing over loaded data, failed refresh
 * over loaded data), ignoring answers that arrive after a newer request. Local changes made while a
 * request is in flight (an item dismissed at once) are applied to its answer too, so the answer
 * cannot bring the item back.
 * Public: useLoad, loadedValue, settleView, withChanges, type LoadView.
 * The loader must be a stable reference (useCallback): a new loader means new filters, which
 * reloads after `delayMs` (debounce for typing). A loader that is not `isEnabled` (its surface is
 * hidden) never runs; it loads when enabled again.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { LoadFailure, LoadResult } from "./load-result";

export type LoadView<T> =
  | { kind: "loading" }
  | { kind: "failed"; failure: LoadFailure }
  | { kind: "loaded"; value: T; isRefreshing: boolean; failure: LoadFailure | null };

/** The view after a load answers: fresh data, or the old data kept with the failure on top. */
export function settleView<T>(previous: LoadView<T>, result: LoadResult<T>): LoadView<T> {
  if (result.kind === "loaded") {
    const { value } = result;
    return { kind: "loaded", value, isRefreshing: false, failure: null };
  }
  // Never hide content the owner already sees behind an error.
  return previous.kind === "loaded"
    ? { ...previous, isRefreshing: false, failure: result }
    : { kind: "failed", failure: result };
}

/** A load answer with the local changes made since its request started applied on top. */
export function withChanges<T>(
  result: LoadResult<T>,
  changes: readonly ((value: T) => T)[],
): LoadResult<T> {
  if (result.kind !== "loaded") return result;
  const { value } = result;
  return { ...result, value: changes.reduce((current, change) => change(current), value) };
}

export function useLoad<T>(load: () => Promise<LoadResult<T>>, delayMs = 0, isEnabled = true) {
  const [view, setView] = useState<LoadView<T>>({ kind: "loading" });
  const latest = useRef(0);
  /** Local changes since the latest request started; its answer gets them applied too. */
  const changesSinceRequest = useRef<((value: T) => T)[]>([]);
  const reload = useCallback(async () => {
    if (!isEnabled) return;
    latest.current += 1;
    const ticket = latest.current;
    changesSinceRequest.current = [];
    setView((previous) =>
      previous.kind === "loaded" ? { ...previous, isRefreshing: true } : { kind: "loading" },
    );
    const result = await load();
    if (ticket === latest.current) {
      const settled = withChanges(result, changesSinceRequest.current);
      setView((previous) => settleView(previous, settled));
    }
  }, [load, isEnabled]);
  useEffect(() => {
    const timer = setTimeout(() => void reload(), delayMs);
    return () => {
      clearTimeout(timer);
      // An answer for filters that are no longer shown must not land.
      latest.current += 1;
    };
  }, [reload, delayMs]);
  /** Changes the loaded value locally, for example after a decision removed an item. */
  const update = useCallback((change: (value: T) => T) => {
    changesSinceRequest.current.push(change);
    setView((previous) => {
      if (previous.kind !== "loaded") return previous;
      const { value } = previous;
      return { ...previous, value: change(value) };
    });
  }, []);
  return { view, reload, update };
}

/** The loaded value, also while refreshing; undefined before the first successful load. */
export function loadedValue<T>(view: LoadView<T>): T | undefined {
  if (view.kind !== "loaded") return undefined;
  const { value } = view;
  return value;
}
