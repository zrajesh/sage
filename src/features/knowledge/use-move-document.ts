"use client";
/**
 * Move to collection (KB-4, design 04 section 12). Responsibility: load the owner's collections when
 * the dialog mounts (it is mounted only while open) and save the choice. Public: useMoveDocument(input).
 */
import { useCallback, useEffect, useState } from "react";
import type { Collection } from "@/contracts/knowledge";
import { resultValue } from "@/features/shell/load-result";
import { fetchCollections, moveDocument } from "./api";

export type CollectionsState = "loading" | "failed" | Collection[];

export function useMoveDocument(input: { id: string; onMoved: () => void }) {
  const { id, onMoved } = input;
  const [collections, setCollections] = useState<CollectionsState>("loading");
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    void fetchCollections().then((result) => {
      if (isCurrent) setCollections(resultValue(result) ?? "failed");
    });
    return () => {
      isCurrent = false;
    };
  }, []);

  const save = useCallback(
    async (collectionId: string | null) => {
      setIsSaving(true);
      const isSaved = await moveDocument(id, collectionId);
      setIsSaving(false);
      setHasFailed(!isSaved);
      if (isSaved) onMoved();
    },
    [id, onMoved],
  );
  return { collections, isSaving, hasFailed, save };
}
