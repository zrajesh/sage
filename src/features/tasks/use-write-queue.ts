"use client";
/**
 * Task write ordering. Responsibility: send a screen's task writes one after another and remember
 * the newest version each write returned, so a second change made before the reload lands carries
 * the right version instead of failing as "changed somewhere else" (version check, ADR-031).
 * Public: useWriteQueue.
 */
import { useCallback, useRef } from "react";
import type { TaskWrite } from "./api";

export function useWriteQueue() {
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const versions = useRef(new Map<string, number>());
  /** Runs `work` after every write queued before it has finished, whatever their outcome. */
  const enqueue = useCallback(<T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.current.then(work, work);
    tail.current = next.catch(() => undefined);
    return next;
  }, []);
  /** The newest version known for a task: the loaded one or a later one a write returned. */
  const versionOf = useCallback(
    (id: string, loaded: number) => Math.max(loaded, versions.current.get(id) ?? 0),
    [],
  );
  /** Remembers the version a saved write returned. */
  const noteWrite = useCallback((id: string, write: TaskWrite) => {
    if (write.kind !== "saved") return;
    const { version } = write;
    if (version !== null) versions.current.set(id, version);
  }, []);
  return { enqueue, versionOf, noteWrite };
}
