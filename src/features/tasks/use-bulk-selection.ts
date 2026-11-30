"use client";
/**
 * Bulk selection state for the Tasks list. Responsibility: selection mode, the selected task IDs
 * (kept to tasks still in the list), and applying one bulk change with an outcome toast that offers
 * Undo for every change except delete (design 05, reversible internal change). Public:
 * useBulkSelection.
 */
import { useCallback, useMemo, useState } from "react";
import { useToast } from "@/components/ui/toast";
import type { BulkTaskChange, TaskItem } from "@/contracts/tasks";
import { bulkChangeTasks } from "./api";
import { bulkOutcome, undoBodies } from "./bulk";

/** Runs the undo changes one after another; true when every one was saved. */
async function undoAll(bodies: ReturnType<typeof undoBodies>): Promise<boolean> {
  for (const body of bodies) {
    if ((await bulkChangeTasks(body)).kind === "failed") return false;
  }
  return true;
}

export function useBulkSelection(input: {
  items: readonly TaskItem[] | undefined;
  onChanged: () => void;
}) {
  const { items, onChanged } = input;
  const toast = useToast();
  const [isSelecting, setSelecting] = useState(false);
  const [chosenIds, setChosenIds] = useState<ReadonlySet<string>>(new Set());
  const [isBusy, setBusy] = useState(false);
  // Tasks that left the list (another view, filter or a reload) stop counting as selected.
  const selected = useMemo(
    () => (items ?? []).filter(({ id }) => chosenIds.has(id)),
    [items, chosenIds],
  );
  const toggle = useCallback((id: string, isOn: boolean) => {
    setChosenIds((current) => {
      const next = new Set(current);
      if (isOn) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const setMany = useCallback((ids: readonly string[], isOn: boolean) => {
    setChosenIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (isOn) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);
  const start = useCallback(() => {
    setSelecting(true);
  }, []);
  const stop = useCallback(() => {
    setSelecting(false);
    setChosenIds(new Set());
  }, []);
  const apply = useCallback(
    async (change: BulkTaskChange) => {
      if (selected.length === 0) return;
      setBusy(true);
      const result = await bulkChangeTasks({ ids: selected.map(({ id }) => id), change });
      setBusy(false);
      if (result.kind === "failed") {
        const { message } = result;
        toast({ tone: "danger", title: message });
        onChanged();
        return;
      }
      const { count } = result;
      const bodies = change.kind === "delete" ? [] : undoBodies(selected, change);
      const undo = async () => {
        if (!(await undoAll(bodies))) {
          toast({ tone: "danger", title: "Could not undo. Try again." });
        }
        onChanged();
      };
      toast({
        tone: "success",
        title: bulkOutcome(change, count),
        ...(bodies.length === 0 ? {} : { action: { label: "Undo", run: () => void undo() } }),
      });
      stop();
      onChanged();
    },
    [selected, toast, onChanged, stop],
  );
  return { isSelecting, selected, chosenIds, isBusy, toggle, setMany, start, stop, apply };
}
