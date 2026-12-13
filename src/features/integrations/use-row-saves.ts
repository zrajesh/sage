/**
 * Per-row saves for settings that save at once (tool permissions, repository access). Responsibility:
 * show the chosen value straight away (design 00 rule 11), run each row's saves one after another so
 * the last choice wins, never drop a change made while another row saves, and after the last save of
 * a row reload the server's value (a refused save rolls back to it). A failed save hands
 * `onFailure` a retry that makes the same change again.
 * Public: useRowSaves, useSaveFailureToast.
 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/toast";

/** The `onFailure` most rows use: a "Could not save." toast whose Retry makes the change again. */
export function useSaveFailureToast() {
  const toast = useToast();
  return useCallback(
    (retry: () => void) => {
      toast({ tone: "danger", title: "Could not save.", action: { label: "Retry", run: retry } });
    },
    [toast],
  );
}

export function useRowSaves<Value>(options: {
  save: (key: string, value: Value) => Promise<unknown>;
  reload: () => Promise<void>;
  onFailure: (retry: () => void) => void;
}) {
  const { save, reload, onFailure } = options;
  const [pending, setPending] = useState<ReadonlyMap<string, Value>>(new Map());
  const queues = useRef(new Map<string, Promise<void>>());
  // The latest `change`, so a retry offered after a failure makes the change through it.
  const latest = useRef<(key: string, value: Value) => void>(() => undefined);

  const change = useCallback(
    (key: string, value: Value) => {
      setPending((current) => new Map(current).set(key, value));
      const previous = queues.current.get(key) ?? Promise.resolve();
      const retry = () => {
        latest.current(key, value);
      };
      const next = previous.then(async () => {
        try {
          if ((await save(key, value)) === null) onFailure(retry);
        } catch {
          onFailure(retry);
        }
      });
      queues.current.set(key, next);
      void next.then(async () => {
        if (queues.current.get(key) !== next) return;
        queues.current.delete(key);
        await reload();
        setPending((current) => {
          const rest = new Map(current);
          rest.delete(key);
          return rest;
        });
      });
    },
    [save, reload, onFailure],
  );
  useEffect(() => {
    latest.current = change;
  }, [change]);

  return { pending, change };
}
