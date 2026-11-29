"use client";
/**
 * Collections list (design 04, section 11; KB-4): All documents plus the owner's collections with
 * their document counts, and "New collection". A column on wide screens, a scrolling row of chips
 * on phones. Choosing one filters the documents and search, and new documents go into it.
 */
import { useState, type SyntheticEvent } from "react";
import type { Collection } from "@/contracts/knowledge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, TextInput } from "@/components/ui/field";
import { createCollection } from "./api";

type NavProps = {
  collections: readonly Collection[];
  selectedId: string | undefined;
  onSelect: (id: string | undefined) => void;
  onCreated: (collection: Collection) => void;
};

const ITEM =
  "shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-sm [@media(pointer:coarse)]:min-h-[44px] lg:w-full lg:whitespace-normal lg:break-words";
const SELECTED = "bg-accent-soft font-medium text-accent-soft-fg";
const IDLE = "text-text hover:bg-surface-2";

function NewCollectionDialog(props: {
  open: boolean;
  onClose: () => void;
  onCreated: (collection: Collection) => void;
}) {
  const { open, onClose, onCreated } = props;
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setSaving] = useState(false);
  const close = () => {
    setName("");
    setError("");
    onClose();
  };
  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    setSaving(true);
    const { collection, message } = await createCollection(name.trim());
    setSaving(false);
    if (collection === undefined) {
      setError(message);
      return;
    }
    onCreated(collection);
    close();
  };
  return (
    <Dialog open={open} onClose={close} title="New collection">
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <Field id="collection-name" label="Name" {...(error === "" ? {} : { error })}>
          <TextInput
            id="collection-name"
            value={name}
            maxLength={80}
            invalid={error !== ""}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </Field>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" loading={isSaving} disabled={name.trim() === ""}>
            Create collection
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function CollectionsNav(props: NavProps) {
  const { collections, selectedId, onSelect, onCreated } = props;
  const [isCreating, setCreating] = useState(false);
  const entries = [
    { id: undefined, label: "All documents" },
    ...collections.map(({ id, name, documentCount }) => ({
      id,
      label: `${name} (${documentCount})`,
    })),
  ];
  return (
    <nav aria-label="Collections" className="flex flex-col gap-2 lg:w-56 lg:shrink-0">
      <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0">
        {entries.map(({ id, label }) => {
          const isSelected = id === selectedId;
          return (
            <li key={id ?? "all"}>
              <button
                type="button"
                aria-current={isSelected ? "page" : undefined}
                className={`${ITEM} ${isSelected ? SELECTED : IDLE}`}
                onClick={() => {
                  onSelect(id);
                }}
              >
                {label}
              </button>
            </li>
          );
        })}
      </ul>
      <div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setCreating(true);
          }}
        >
          New collection
        </Button>
      </div>
      <NewCollectionDialog
        open={isCreating}
        onClose={() => {
          setCreating(false);
        }}
        onCreated={onCreated}
      />
    </nav>
  );
}
