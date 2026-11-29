"use client";
/** Move dialog (design 04 section 12): pick one collection, or none, for a document. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/surface";
import { useMoveDocument, type CollectionsState } from "./use-move-document";

const NONE = "";

function Choices(props: {
  collections: CollectionsState;
  value: string;
  onChange: (value: string) => void;
}) {
  const { collections, value, onChange } = props;
  if (collections === "loading") return <Skeleton className="h-24 w-full" />;
  if (collections === "failed") {
    return <p role="alert">Could not load your collections. Close and try again.</p>;
  }
  const options = [{ id: NONE, name: "No collection" }, ...collections];
  return (
    <fieldset className="flex flex-col">
      <legend className="sr-only">Collection</legend>
      {options.map(({ id, name }) => {
        const inputId = `move-to-${id === NONE ? "none" : id}`;
        return (
          <label
            key={inputId}
            htmlFor={inputId}
            className="flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-surface-2 [@media(pointer:coarse)]:min-h-[44px]"
          >
            <input
              id={inputId}
              type="radio"
              aria-label={name}
              name="collection"
              value={id}
              checked={value === id}
              onChange={() => {
                onChange(id);
              }}
              className="size-4 accent-[var(--accent)]"
            />
            <span className="min-w-0 break-words">{name}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

export function MoveDialog(props: {
  id: string;
  open: boolean;
  currentCollectionId: string | null;
  onClose: () => void;
  onMoved: () => void;
}) {
  const { id, open, currentCollectionId, onClose, onMoved } = props;
  const [value, setValue] = useState(currentCollectionId ?? NONE);
  const { collections, isSaving, hasFailed, save } = useMoveDocument({ id, onMoved });
  const footer = (
    <>
      <Button variant="secondary" onClick={onClose}>
        Cancel
      </Button>
      <Button
        variant="primary"
        loading={isSaving}
        disabled={typeof collections === "string"}
        onClick={() => void save(value === NONE ? null : value)}
      >
        Move
      </Button>
    </>
  );
  return (
    <Dialog open={open} onClose={onClose} title="Move to collection" footer={footer}>
      <Choices collections={collections} value={value} onChange={setValue} />
      {hasFailed ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          Could not move the document. Try again.
        </p>
      ) : null}
    </Dialog>
  );
}
