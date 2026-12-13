"use client";
/**
 * Choice controls (design 02, sections 2 and 5). Responsibility: Checkbox, Switch, SegmentedControl,
 * RadioList and Tabs with correct roles and keyboard behaviour. Public: Checkbox, Switch,
 * SegmentedControl, RadioList, Tabs.
 */
import { useEffect, useId, useRef, type KeyboardEvent } from "react";

const FOCUS = "focus-ring";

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
    <label htmlFor={id} className="flex min-h-6 items-center gap-2 text-sm coarse:min-h-tap">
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
    <div className="flex min-h-6 items-center justify-between gap-3 coarse:min-h-tap">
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
        className="group inline-flex shrink-0 touch-manipulation items-center justify-center rounded-full outline-none disabled:opacity-50 coarse:size-tap"
      >
        {/* The track is the visible switch; on touch the button around it is the 44 px target. */}
        <span
          aria-hidden="true"
          className={`relative h-[18px] w-8 rounded-full transition-colors duration-[var(--motion-fast)] group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-ring ${
            checked ? "bg-accent" : "bg-border-strong"
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 size-3.5 rounded-full bg-surface transition-transform duration-[var(--motion-fast)] ${
              checked ? "translate-x-3.5" : ""
            }`}
          />
        </span>
      </button>
    </div>
  );
}

type Option<T extends string> = { value: T; label: string; description?: string };

/** Radio groups answer all four arrows; horizontal tabs only left and right (WAI-ARIA). */
function arrowTarget(
  event: KeyboardEvent,
  position: { count: number; index: number; isRadio: boolean },
): number | undefined {
  const { count, index, isRadio } = position;
  if (event.key === "ArrowRight" || (isRadio && event.key === "ArrowDown")) {
    return (index + 1) % count;
  }
  if (event.key === "ArrowLeft" || (isRadio && event.key === "ArrowUp")) {
    return (index - 1 + count) % count;
  }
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
  const baseId = useId();
  return (
    <div role={role} aria-label={label} className={groupClass}>
      {options.map((option, index) => {
        const { value: optionValue, label: optionLabel, description } = option;
        const selected = optionValue === value;
        const textId = `${baseId}-${String(index)}`;
        // With a description, the label alone names the option and the description describes it.
        const naming =
          description === undefined
            ? {}
            : { "aria-labelledby": `${textId}-label`, "aria-describedby": `${textId}-text` };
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
            {...naming}
            onClick={() => {
              onChange(optionValue);
            }}
            onKeyDown={(event) => {
              const next = arrowTarget(event, {
                count: options.length,
                index,
                isRadio: itemRole === "radio",
              });
              const target = next === undefined ? undefined : options[next];
              if (target === undefined || next === undefined) return;
              event.preventDefault();
              if (activation === "auto") onChange(target.value);
              refs.current[next]?.focus();
            }}
            className={`${itemClass(selected)} ${FOCUS}`}
          >
            {description === undefined ? (
              optionLabel
            ) : (
              <RadioText
                id={textId}
                label={optionLabel}
                description={description}
                selected={selected}
              />
            )}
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
        `min-h-7 touch-manipulation rounded-sm px-3 text-sm font-medium coarse:min-h-tap coarse:min-w-tap ${selected ? "bg-surface text-text shadow-1" : "text-muted hover:text-text"}`
      }
    />
  );
}

function RadioText(props: { id: string; label: string; description: string; selected: boolean }) {
  const { id, label, description, selected } = props;
  return (
    <span className="flex items-start gap-3 text-left">
      <span
        aria-hidden="true"
        className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${
          selected ? "border-accent" : "border-border-strong"
        }`}
      >
        {selected ? <span className="size-2 rounded-full bg-accent" /> : null}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span id={`${id}-label`} className="text-sm font-medium text-text">
          {label}
        </span>
        <span id={`${id}-text`} className="text-sm text-muted">
          {description}
        </span>
      </span>
    </span>
  );
}

/** Stacked radio options, each with a line explaining what it allows. */
export function RadioList<T extends string>(props: GroupProps<T>) {
  return (
    <RovingGroup
      {...props}
      role="radiogroup"
      itemRole="radio"
      groupClass="flex flex-col gap-2"
      itemClass={(selected) =>
        `min-h-[44px] w-full rounded-md border p-3 ${
          selected ? "border-accent bg-surface-2" : "border-border hover:bg-surface-2"
        }`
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
        `-mb-px min-h-9 touch-manipulation border-b-2 px-1 text-sm font-medium whitespace-nowrap coarse:min-h-tap coarse:min-w-tap ${
          selected ? "border-accent text-text" : "border-transparent text-muted hover:text-text"
        }`
      }
    />
  );
}
