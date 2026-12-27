"use client";
/**
 * Tooltip (design 02, section 3): `text-xs` on an inverted surface, shown 400 ms after the pointer
 * rests on its trigger or at once when the trigger gets keyboard focus; Escape, leaving or blur
 * hide it. It never holds actions. Responsibility: the timing and placement only. When the text
 * repeats the trigger's accessible name (an icon rail label) it is hidden from assistive
 * technology; otherwise it describes the trigger through `aria-describedby`. Public: Tooltip, TOOLTIP_DELAY_MS.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export const TOOLTIP_DELAY_MS = 400;

type TooltipProps = {
  text: string;
  /** Renders the trigger; put `describedBy` on its focusable element as `aria-describedby`. */
  children: (describedBy: string | undefined) => ReactNode;
  side?: "right" | "top" | "bottom";
  /** The text is already the trigger's name, so screen readers skip it. */
  isNameRepeat?: boolean;
  /** Off (an expanded sidebar shows its labels) renders the trigger alone. */
  isEnabled?: boolean;
};

type Side = NonNullable<TooltipProps["side"]>;
type Place = { top: number; left: number; transform: string };
const GAP = 8;

/**
 * Fixed to the viewport beside the trigger, so a scrolling container (the sidebar rail) does not
 * clip it.
 */
function placeBeside(root: HTMLElement, side: Side): Place {
  const { top, right, bottom, left, width, height } = root.getBoundingClientRect();
  if (side === "right")
    return { top: top + height / 2, left: right + GAP, transform: "translateY(-50%)" };
  const centre = left + width / 2;
  if (side === "top") return { top: top - GAP, left: centre, transform: "translate(-50%, -100%)" };
  return { top: bottom + GAP, left: centre, transform: "translateX(-50%)" };
}

/** Shows after a pointer rest or a keyboard focus inside `root`; hides on leave, blur or Escape. */
function useTooltipPlace(isEnabled: boolean, side: Side) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!isEnabled || root === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = () => {
      setPlace(placeBeside(root, side));
    };
    const hide = () => {
      clearTimeout(timer);
      setPlace(null);
    };
    const onEnter = () => {
      clearTimeout(timer);
      timer = setTimeout(show, TOOLTIP_DELAY_MS);
    };
    const onFocus = ({ target }: FocusEvent) => {
      if (target instanceof Element && target.matches(":focus-visible")) show();
    };
    const onKey = ({ key }: KeyboardEvent) => {
      if (key === "Escape") hide();
    };
    root.addEventListener("pointerenter", onEnter);
    root.addEventListener("pointerleave", hide);
    root.addEventListener("focusin", onFocus);
    root.addEventListener("focusout", hide);
    root.addEventListener("pointerdown", hide);
    document.addEventListener("keydown", onKey);
    // A fixed tooltip would drift from its trigger while anything scrolls.
    window.addEventListener("scroll", hide, true);
    return () => {
      hide();
      root.removeEventListener("pointerenter", onEnter);
      root.removeEventListener("pointerleave", hide);
      root.removeEventListener("focusin", onFocus);
      root.removeEventListener("focusout", hide);
      root.removeEventListener("pointerdown", hide);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, true);
    };
  }, [isEnabled, side]);
  return { rootRef, place: isEnabled ? place : null };
}

export function Tooltip(props: TooltipProps) {
  const { text, children, side = "top", isNameRepeat = false, isEnabled = true } = props;
  const id = useId();
  const { rootRef, place } = useTooltipPlace(isEnabled, side);
  const describedBy = isNameRepeat ? undefined : id;
  if (!isEnabled) return children(undefined);
  return (
    <span ref={rootRef} className="relative flex">
      {children(describedBy)}
      <span
        id={id}
        role={isNameRepeat ? undefined : "tooltip"}
        aria-hidden={isNameRepeat || undefined}
        hidden={place === null}
        style={place ?? undefined}
        className="pointer-events-none fixed z-40 rounded-sm bg-text px-2 py-1 text-xs whitespace-nowrap text-bg shadow-2"
      >
        {text}
      </span>
    </span>
  );
}
