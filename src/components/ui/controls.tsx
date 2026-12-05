"use client";
/**
 * Choice controls (design 02, sections 2 and 5). Responsibility: Checkbox, Switch, SegmentedControl
 * and Tabs with correct roles and keyboard behaviour. Public: Checkbox, Switch, SegmentedControl, Tabs.
 */
import { useEffect, useRef, type KeyboardEvent } from "react";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

type CheckboxProps = {
  id: string;
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

export function Checkbox({
  id,
  label,
  checked,
  indeterminate = false,
  disabled,
  onChange,
}: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current !== null) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label htmlFor={id} className="flex min-h-[44px] items-center gap-2 text-sm sm:min-h-6">
      <input
        ref={ref}
        id={id}
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
        className={`size-4 rounded-sm accent-[var(--accent)] ${FOCUS}`}
      />
      {label}
    </label>
  );
}

type SwitchProps = {
  label: string;
  checked: boolean;
  disabled?: boolean;
  /** Keeps the label for assistive technology only, for a table cell whose column names it. */
  isLabelHidden?: boolean;
  onChange: (on: boolean) => void;
};

/** Takes effect immediately; the label sits on the left unless hidden. */
export function Switch({ label, checked, disabled, isLabelHidden = false, onChange }: SwitchProps) {
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-3 sm:min-h-6">
      {isLabelHidden ? null : <span className="text-sm">{label}</span>}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => {
          onChange(!checked);
        }}
        className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors duration-[var(--motion-fast)] disabled:opacity-50 ${FOCUS} ${
          checked ? "bg-accent" : "bg-border-strong"
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute top-0.5 left-0.5 size-3.5 rounded-full bg-surface transition-transform duration-[var(--motion-fast)] ${
            checked ? "translate-x-3.5" : ""
          }`}
        />
      </button>
    </div>
  );
}

type Option<T extends string> = { value: T; label: string };

function arrowTarget(event: KeyboardEvent, count: number, index: number): number | undefined {
  if (event.key === "ArrowRight") return (index + 1) % count;
  if (event.key === "ArrowLeft") return (index - 1 + count) % count;
  if (event.key === "Home") return 0;
  if (event.key === "End") return count - 1;
  return undefined;
}

type GroupProps<T extends string> = {
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  /**
   * "auto" (default): arrows move and select. "manual": arrows only move focus and Space or Enter
   * selects, for settings that save at once (a stray arrow must not change a permission).
   */
  activation?: "auto" | "manual";
};

/** Roving-tabindex group: arrows move and select, only the selected item is a tab stop. */
function RovingGroup<T extends string>(
  props: GroupProps<T> & {
    role: "radiogroup" | "tablist";
    itemRole: "radio" | "tab";
    itemClass: (selected: boolean) => string;
    groupClass: string;
  },
) {
  const { label, options, value, onChange, role, itemRole, itemClass, groupClass } = props;
  const { activation = "auto" } = props;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div role={role} aria-label={label} className={groupClass}>
      {options.map((option, index) => {
        const { value: optionValue, label: optionLabel } = option;
        const selected = optionValue === value;
        return (
          <button
            key={optionValue}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role={itemRole}
            aria-checked={itemRole === "radio" ? selected : undefined}
            aria-selected={itemRole === "tab" ? selected : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              onChange(optionValue);
            }}
            onKeyDown={(event) => {
              const next = arrowTarget(event, options.length, index);
              const target = next === undefined ? undefined : options[next];
              if (target === undefined || next === undefined) return;
              event.preventDefault();
              if (activation === "auto") onChange(target.value);
              refs.current[next]?.focus();
            }}
            className={`${itemClass(selected)} ${FOCUS}`}
          >
            {optionLabel}
          </button>
        );
      })}
    </div>
  );
}

/** Two to four options on a surface-2 track. */
export function SegmentedControl<T extends string>(props: GroupProps<T>) {
  return (
    <RovingGroup
      {...props}
      role="radiogroup"
      itemRole="radio"
      groupClass="inline-flex rounded-md bg-surface-2 p-0.5"
      itemClass={(selected) =>
        `min-h-[44px] rounded-sm px-3 text-sm font-medium sm:min-h-7 ${selected ? "bg-surface text-text shadow-1" : "text-muted hover:text-text"}`
      }
    />
  );
}

/** Underline tabs; the caller renders the panel and labels it with the selected tab. */
export function Tabs<T extends string>(props: GroupProps<T>) {
  return (
    <RovingGroup
      {...props}
      role="tablist"
      itemRole="tab"
      groupClass="flex gap-4 overflow-x-auto border-b border-border"
      itemClass={(selected) =>
        `-mb-px min-h-[44px] border-b-2 px-1 text-sm font-medium whitespace-nowrap sm:min-h-9 ${
          selected ? "border-accent text-text" : "border-transparent text-muted hover:text-text"
        }`
      }
    />
  );
}
