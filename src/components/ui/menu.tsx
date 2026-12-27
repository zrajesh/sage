"use client";
/**
 * Dropdown menu (design 02, section 6). Responsibility: a "More" trigger that opens a list of
 * actions with menu semantics: arrow keys, Home and End move, Escape and Tab close, focus returns
 * to the trigger, a click outside closes. Destructive items sit at the bottom in danger text.
 * A custom trigger (the account avatar) may replace the "More" icon; "above-start" opens the list
 * above the trigger in fixed position, so a scrolling sidebar does not clip it.
 * Public: DropdownMenu, MenuItem, MenuTrigger.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export type MenuItem = { label: string; onSelect: () => void; isDestructive?: boolean };

/** A trigger other than the "More" icon: its content and classes (focus ring is added). */
export type MenuTrigger = { content: ReactNode; className: string };

type Placement = "below-end" | "above-start";

const MENU_GAP = 8;

const FOCUS = "focus-ring";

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

/** A fixed list no longer sits by its trigger once the page scrolls or resizes: close it. */
function useCloseOnMove(isActive: boolean, close: () => void) {
  useEffect(() => {
    if (!isActive) return;
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [isActive, close]);
}

const MORE_TRIGGER: MenuTrigger = {
  content: <MoreIcon />,
  className:
    "inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-text coarse:size-tap",
};

/** Fixed position above the trigger, left-aligned with it, measured when the menu opens. */
function abovePosition(trigger: HTMLButtonElement | null): CSSProperties | undefined {
  if (trigger === null) return undefined;
  const { left, top } = trigger.getBoundingClientRect();
  return { position: "fixed", left, bottom: window.innerHeight - top + MENU_GAP };
}

const LIST_CLASS = {
  "below-end": "absolute top-full right-0 mt-2",
  "above-start": "",
} as const;

type DropdownMenuProps = {
  label: string;
  items: readonly MenuItem[];
  trigger?: MenuTrigger;
  placement?: Placement;
};

/** The items, destructive ones last after a separator; a pick closes the menu first. */
function MenuItems(props: { items: readonly MenuItem[]; onPick: () => void }) {
  const { items, onPick } = props;
  const ordered = [
    ...items.filter((item) => item.isDestructive !== true),
    ...items.filter((item) => item.isDestructive === true),
  ];
  const firstDestructive = ordered.findIndex((item) => item.isDestructive === true);
  return ordered.map(({ label, onSelect, isDestructive = false }, index) => (
    <Fragment key={label}>
      {isDestructive && index === firstDestructive && index > 0 ? (
        <div role="separator" className="my-1 h-px bg-border" />
      ) : null}
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        onClick={() => {
          onPick();
          onSelect();
        }}
        className={`flex h-8 w-full items-center rounded-sm px-2 text-left text-sm hover:bg-surface-2 coarse:min-h-tap ${FOCUS} ${
          isDestructive ? "text-danger" : "text-text"
        }`}
      >
        {label}
      </button>
    </Fragment>
  ));
}

export function DropdownMenu(props: DropdownMenuProps) {
  const { label, items, trigger = MORE_TRIGGER, placement = "below-end" } = props;
  const { className, content } = trigger;
  const [isOpen, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties | undefined>(undefined);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  const rootRef = useCloseOnOutsideClick(isOpen, close);
  useCloseOnMove(isOpen && placement === "above-start", close);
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
          if (placement === "above-start") setPosition(abovePosition(triggerRef.current));
          setOpen((was) => !was);
        }}
        className={`${className} ${FOCUS}`}
      >
        {content}
      </button>
      {isOpen ? (
        <div
          ref={listRef}
          id={menuId}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          onKeyDown={onKeyDown}
          style={placement === "above-start" ? position : undefined}
          className={`${LIST_CLASS[placement]} z-20 flex min-w-[176px] flex-col rounded-md border border-border bg-surface p-1 shadow-2`}
        >
          <MenuItems items={items} onPick={closeAndReturn} />
        </div>
      ) : null}
    </div>
  );
}
