/**
 * Per-row saves for settings that save at once (tool permissions, repository access). Responsibility:
 * show the chosen value straight away (design 00 rule 11), run each row's saves one after another so
 * the last choice wins, never drop a change made while another row saves, and after the last save of
 * a row reload the server's value (a refused save rolls back to it).
 * Public: useRowSaves.
 */
"use client";

import { useCallback, useRef, useState } from "react";

export function useRowSaves<Value>(options: {
  save: (key: string, value: Value) => Promise<unknown>;
  reload: () => Promise<void>;
  onFailure: () => void;
}) {
  const { save, reload, onFailure } = options;
  const [pending, setPending] = useState<ReadonlyMap<string, Value>>(new Map());
  const queues = useRef(new Map<string, Promise<void>>());

  const change = useCallback(
    (key: string, value: Value) => {
      setPending((current) => new Map(current).set(key, value));
      const previous = queues.current.get(key) ?? Promise.resolve();
      const next = previous.then(async () => {
        try {
          if ((await save(key, value)) === null) onFailure();
        } catch {
          onFailure();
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

  return { pending, change };
}
