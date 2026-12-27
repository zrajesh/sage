"use client";
/**
 * Combobox (design 02, section 2): a searchable select with an optional create entry
 * ("Create project 'X'"). Responsibility: the ARIA 1.2 editable combobox with list autocomplete:
 * typing filters, arrow keys move the active entry while focus stays in the field, Enter picks,
 * Escape closes the list (then clears the text). The list drops below the field, or sits in the
 * flow and stays open (`isInline`) inside a popover. Public: Combobox.
 */
import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { comboboxEntries, type ComboboxEntry, type ComboboxOption } from "./combobox-options";

type ComboboxProps = {
  id: string;
  /** The accessible name when no visible label points at the field. */
  label: string;
  options: readonly ComboboxOption[];
  /** The chosen option's value, marked in the list; null when none is chosen. */
  value: string | null;
  onSelect: (option: ComboboxOption) => void;
  /** With onCreate, offers a create entry for text that matches no option exactly. */
  createLabel?: (query: string) => string;
  onCreate?: (query: string) => void;
  placeholder?: string;
  isInline?: boolean;
  isDisabled?: boolean;
  /** Focuses the field when it mounts: only for a popover opened to pick, as a dialog would. */
  isFocusedOnMount?: boolean;
};

const ENTRY =
  "flex min-h-8 w-full cursor-default items-center gap-2 rounded-sm px-2 text-left text-sm coarse:min-h-tap";

function CheckIcon({ isShown }: { isShown: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0" fill="none">
      {isShown ? (
        <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      ) : null}
    </svg>
  );
}

const wrap = (index: number, count: number) => ((index % count) + count) % count;

type ListProps = {
  listId: string;
  label: string;
  entries: readonly ComboboxEntry[];
  activeIndex: number;
  value: string | null;
  isInline: boolean;
  onChoose: (entry: ComboboxEntry) => void;
};

function EntryList({ listId, label, entries, activeIndex, value, isInline, onChoose }: ListProps) {
  const place = isInline
    ? "mt-2 max-h-56"
    : "absolute top-full right-0 left-0 z-30 mt-1 max-h-60 border border-border bg-surface shadow-2";
  return (
    <div className={`overflow-y-auto rounded-md p-1 ${place}`}>
      {entries.length === 0 ? <p className="px-2 py-1.5 text-sm text-muted">No matches</p> : null}
      <div id={listId} role="listbox" aria-label={label} hidden={entries.length === 0}>
        {entries.map((entry, index) => {
          const { kind, value: entryValue, label: entryLabel } = entry;
          const isChosen = kind === "option" && entryValue === value;
          return (
            // Focus stays in the field (aria-activedescendant); the list only takes the pointer.
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events
            <div
              key={`${kind}-${entryValue}`}
              id={`${listId}-${index}`}
              role="option"
              tabIndex={-1}
              aria-selected={isChosen}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                onChoose(entry);
              }}
              className={`${ENTRY} ${index === activeIndex ? "bg-surface-2" : ""} ${
                kind === "create" ? "text-accent-soft-fg" : "text-text"
              } hover:bg-surface-2`}
            >
              <CheckIcon isShown={isChosen} />
              <span className="min-w-0 truncate" title={entryLabel}>
                {entryLabel}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type KeyHandlers = {
  isOpen: boolean;
  /** An inline list never closes, so Escape only clears the text, then reaches the popover. */
  isInline: boolean;
  count: number;
  setOpen: (isOpen: boolean) => void;
  setActive: (update: (index: number) => number) => void;
  chooseActive: () => void;
  clear: () => boolean;
};

/** Answers whether the key was handled, so the caller stops it reaching a popover around it. */
function handleKey(key: string, handlers: KeyHandlers): boolean {
  const { isOpen, isInline, count, setOpen, setActive, chooseActive, clear } = handlers;
  if (key === "ArrowDown" || key === "ArrowUp") {
    const step = key === "ArrowDown" ? 1 : -1;
    if (!isOpen) setActive(() => (step === 1 ? 0 : count - 1));
    else if (count > 0) setActive((index) => wrap(index + step, count));
    setOpen(true);
    return true;
  }
  if (key === "Enter") {
    if (isOpen && count > 0) chooseActive();
    return true;
  }
  if (key !== "Escape") return false;
  if (isOpen && !isInline) {
    setOpen(false);
    return true;
  }
  return clear();
}

/** The query, the open list and the active entry, with the field's key handling. */
function useComboboxState(props: ComboboxProps) {
  const { options, onSelect, createLabel, onCreate, isInline = false } = props;
  const [query, setQuery] = useState("");
  const [isListOpen, setListOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const isOpen = isInline || isListOpen;
  const entries = comboboxEntries({
    options,
    query,
    createLabel: onCreate === undefined ? undefined : createLabel,
  });
  const active = isOpen ? entries[activeIndex] : undefined;

  const choose = ({ kind, value, label }: ComboboxEntry) => {
    if (kind === "option") onSelect({ value, label });
    else onCreate?.(value);
    setQuery("");
    setActiveIndex(0);
    setListOpen(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const { key, nativeEvent } = event;
    if (nativeEvent.isComposing) return;
    const isHandled = handleKey(key, {
      isOpen,
      isInline,
      count: entries.length,
      setOpen: setListOpen,
      setActive: setActiveIndex,
      chooseActive: () => {
        if (active !== undefined) choose(active);
      },
      clear: () => {
        if (query === "") return false;
        setQuery("");
        return true;
      },
    });
    if (!isHandled) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const type = (text: string) => {
    setQuery(text);
    setActiveIndex(0);
    setListOpen(true);
  };
  return { query, type, isOpen, setListOpen, entries, activeIndex, active, choose, onKeyDown };
}

export function Combobox(props: ComboboxProps) {
  const { id, label, value, placeholder } = props;
  const { isInline = false, isDisabled = false, isFocusedOnMount = false } = props;
  const listId = useId();
  const state = useComboboxState(props);
  const { query, type, isOpen, setListOpen, entries, activeIndex, active, choose, onKeyDown } =
    state;
  const activeId = active === undefined ? undefined : `${listId}-${activeIndex}`;

  useEffect(() => {
    if (activeId === undefined) return;
    document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        autoComplete="off"
        // A popover that opens for typing focuses its field, as a dialog focuses its first control.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus={isFocusedOnMount}
        disabled={isDisabled}
        placeholder={placeholder}
        value={query}
        onChange={(event) => {
          type(event.target.value);
        }}
        onFocus={() => {
          setListOpen(true);
        }}
        onBlur={() => {
          setListOpen(false);
        }}
        onKeyDown={onKeyDown}
        className="h-8 w-full rounded-sm border border-border-strong bg-surface px-3 text-base text-text placeholder:text-subtle hover:border-text-muted disabled:opacity-50 coarse:h-tap"
      />
      {isOpen ? (
        <EntryList
          listId={listId}
          label={label}
          entries={entries}
          activeIndex={activeIndex}
          value={value}
          isInline={isInline}
          onChoose={choose}
        />
      ) : null}
    </div>
  );
}
