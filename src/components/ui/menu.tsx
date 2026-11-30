"use client";
/**
 * Dropdown menu (design 02, section 6). Responsibility: a "More" trigger that opens a list of
 * actions with menu semantics: arrow keys, Home and End move, Escape and Tab close, focus returns
 * to the trigger, a click outside closes. Destructive items sit at the bottom in danger text.
 * Public: DropdownMenu, MenuItem.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

export type MenuItem = { label: string; onSelect: () => void; isDestructive?: boolean };

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function MoreIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="currentColor">
      <circle cx="3" cy="8" r="1.4" />
      <circle cx="8" cy="8" r="1.4" />
      <circle cx="13" cy="8" r="1.4" />
    </svg>
  );
}

function focusItem(list: HTMLDivElement | null, index: number) {
  const items = list?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [];
  const count = items.length;
  if (count === 0) return;
  items[((index % count) + count) % count]?.focus();
}

function currentIndex(list: HTMLDivElement) {
  const items = [...list.querySelectorAll('[role="menuitem"]')];
  return items.findIndex((item) => item === document.activeElement);
}

/** Moves focus for arrow, Home and End keys; answers whether the key was handled. */
function moveFocus(list: HTMLDivElement, key: string): boolean {
  const index = currentIndex(list);
  const steps: Record<string, number> = {
    ArrowDown: index + 1,
    ArrowUp: index - 1,
    Home: 0,
    End: -1,
  };
  const target = steps[key];
  if (target === undefined) return false;
  focusItem(list, target);
  return true;
}

function useCloseOnOutsideClick(isOpen: boolean, close: () => void) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const onPointer = (event: PointerEvent) => {
      const { target } = event;
      if (target instanceof Node && rootRef.current?.contains(target) !== true) close();
    };
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [isOpen, close]);
  return rootRef;
}

export function DropdownMenu({ label, items }: { label: string; items: readonly MenuItem[] }) {
  const [isOpen, setOpen] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  const rootRef = useCloseOnOutsideClick(isOpen, close);
  useEffect(() => {
    if (isOpen) focusItem(listRef.current, 0);
  }, [isOpen]);
  const closeAndReturn = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key, currentTarget } = event;
    if (key === "Escape") closeAndReturn();
    else if (key === "Tab") setOpen(false);
    else if (!moveFocus(currentTarget, key)) return;
    if (key !== "Tab") event.preventDefault();
  };
  const ordered = [
    ...items.filter((item) => item.isDestructive !== true),
    ...items.filter((item) => item.isDestructive === true),
  ];
  const firstDestructive = ordered.findIndex((item) => item.isDestructive === true);
  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => {
          setOpen((was) => !was);
        }}
        className={`inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-text [@media(pointer:coarse)]:size-11 ${FOCUS}`}
      >
        <MoreIcon />
      </button>
      {isOpen ? (
        <div
          ref={listRef}
          id={menuId}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          onKeyDown={onKeyDown}
          className="absolute top-full right-0 z-20 mt-2 flex min-w-[176px] flex-col rounded-md border border-border bg-surface p-1 shadow-2"
        >
          {ordered.map(({ label: itemLabel, onSelect, isDestructive = false }, index) => (
            <Fragment key={itemLabel}>
              {isDestructive && index === firstDestructive && index > 0 ? (
                <div role="separator" className="my-1 h-px bg-border" />
              ) : null}
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  closeAndReturn();
                  onSelect();
                }}
                className={`flex h-8 w-full items-center rounded-sm px-2 text-left text-sm hover:bg-surface-2 [@media(pointer:coarse)]:min-h-[44px] ${FOCUS} ${
                  isDestructive ? "text-danger" : "text-text"
                }`}
              >
                {itemLabel}
              </button>
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}
