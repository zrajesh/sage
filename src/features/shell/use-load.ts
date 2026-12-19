"use client";
/**
 * Screen data loading (design 05, data states). Responsibility: turn a loader into one of the
 * states a data surface shows (loading, failed, loaded, refreshing over loaded data, failed refresh
 * over loaded data), ignoring answers that arrive after a newer request. Local changes made while a
 * request is in flight (an item dismissed at once) are applied to its answer too, so the answer
 * cannot bring the item back.
 * Public: useLoad, useInitialLoad, initialView, loadedValue, settleView, withChanges, type LoadView.
 * The loader must be a stable reference (useCallback): a new loader means new filters, which
 * reloads after `delayMs` (debounce for typing). A loader that is not `isEnabled` (its surface is
 * hidden) never runs; it loads when enabled again.
 * useInitialLoad starts from data the page loaded on the server (architecture 05, section 4:
 * server components load initial data), so the first paint already shows it and the first request
 * is skipped; a later loader (new filters) and reload fetch as usual. Without initial data (the
 * server read failed) it loads in the browser like useLoad.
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

/** The first view: the server's data when the page sent it, otherwise loading. */
export function initialView<T>(initial: T | undefined): LoadView<T> {
  return initial === undefined
    ? { kind: "loading" }
    : { kind: "loaded", value: initial, isRefreshing: false, failure: null };
}

type LoadSettings<T> = { delayMs: number; isEnabled: boolean; initial: T | undefined };

export function useLoad<T>(load: () => Promise<LoadResult<T>>, delayMs = 0, isEnabled = true) {
  return useLoadFrom(load, { delayMs, isEnabled, initial: undefined });
}

/** `options` as for useLoad: a debounce for later loads, and whether the surface is shown. */
export function useInitialLoad<T>(
  load: () => Promise<LoadResult<T>>,
  initial: T | undefined,
  options: { delayMs?: number; isEnabled?: boolean } = {},
) {
  const { delayMs = 0, isEnabled = true } = options;
  return useLoadFrom(load, { delayMs, isEnabled, initial });
}

function useLoadFrom<T>(load: () => Promise<LoadResult<T>>, settings: LoadSettings<T>) {
  const { delayMs, isEnabled, initial } = settings;
  const [view, setView] = useState<LoadView<T>>(() => initialView(initial));
  /** The loader the server's data answered; its first automatic load is skipped. */
  const servedLoad = useRef<(() => Promise<LoadResult<T>>) | null>(
    initial === undefined ? null : load,
  );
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
    if (servedLoad.current === load) {
      servedLoad.current = null;
      return;
    }
    const timer = setTimeout(() => void reload(), delayMs);
    return () => {
      clearTimeout(timer);
      // An answer for filters that are no longer shown must not land.
      latest.current += 1;
    };
  }, [reload, delayMs, load]);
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
