"use client";
/**
 * Popover (design 02, section 6): level 2, `radius-md`, 8 px from its trigger. Responsibility: a
 * non-modal panel tied to a trigger button: Escape and a press outside close it, Escape returns
 * focus to the trigger, and the panel opens above the trigger when it sits low on the page (the
 * composer). Public: Popover.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

type PopoverProps = {
  /** The trigger's content; its accessible name comes from `triggerLabel` when given. */
  trigger: ReactNode;
  triggerLabel?: string;
  triggerClassName: string;
  /** The panel's accessible name. */
  title: string;
  side?: "above" | "below";
  align?: "start" | "end";
  isDisabled?: boolean;
  /** Rendered only while open; `close` shuts the panel and returns focus to the trigger. */
  children: (close: () => void) => ReactNode;
};

const SIDES = { above: "bottom-full mb-2", below: "top-full mt-2" } as const;
const ALIGNS = { start: "left-0", end: "right-0" } as const;

export function Popover(props: PopoverProps) {
  const { trigger, triggerLabel, triggerClassName, title, children } = props;
  const { side = "below", align = "start", isDisabled = false } = props;
  const [isOpen, setOpen] = useState(false);
  // Closing on request (Escape, or the content asking) returns focus to the trigger; a press
  // outside leaves focus where the owner put it.
  const [focusRequests, setFocusRequests] = useState(0);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setFocusRequests((count) => count + 1);
  }, []);

  useEffect(() => {
    if (focusRequests > 0) triggerRef.current?.focus();
  }, [focusRequests]);

  useEffect(() => {
    if (!isOpen) return;
    const onPointer = (event: PointerEvent) => {
      const { target } = event;
      if (target instanceof Node && rootRef.current?.contains(target) !== true) setOpen(false);
    };
    // A control inside that handles Escape itself (a combobox closing its list) stops it first.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen, close]);

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-label={triggerLabel}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        disabled={isDisabled}
        onClick={() => {
          setOpen((was) => !was);
        }}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {isOpen ? (
        <div
          id={panelId}
          role="dialog"
          aria-label={title}
          className={`absolute z-30 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-border bg-surface p-2 shadow-2 ${SIDES[side]} ${ALIGNS[align]}`}
        >
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}
