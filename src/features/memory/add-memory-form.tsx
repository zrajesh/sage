"use client";
/**
 * Form to add one memory. Memories typed here are marked as stated by the owner. Optional dates
 * bound when Sage uses it (MEM-6): from the start of the first day to the end of the last, local time.
 */
import { useState, type SyntheticEvent } from "react";
import { MAX_MEMORY_LENGTH, MEMORY_TYPE_VALUES, type MemoryItem } from "@/contracts/memory";
import { Button } from "@/components/ui/button";
import { Field, Textarea, TextInput } from "@/components/ui/field";
import type { NewMemory } from "./api";

type MemoryType = MemoryItem["memoryType"];

function isMemoryType(value: string): value is MemoryType {
  return MEMORY_TYPE_VALUES.some((type) => type === value);
}

const LABELS: Record<MemoryType, string> = {
  profile: "Profile",
  episodic: "Episodic",
  semantic: "Semantic",
  project: "Project",
  procedural: "Procedural",
};

type Dates = { from: string; until: string };

/** A local calendar day as an instant: its first or its last millisecond. */
function dayInstant(day: string, edge: "start" | "end"): string | undefined {
  if (day === "") return undefined;
  const time = edge === "start" ? "T00:00:00" : "T23:59:59.999";
  return new Date(`${day}${time}`).toISOString();
}

function datesError({ from, until }: Dates): string | undefined {
  return from !== "" && until !== "" && until < from
    ? "The last day must not be before the first day."
    : undefined;
}

function DateFields(props: { dates: Dates; onChange: (dates: Dates) => void }) {
  const { dates, onChange } = props;
  const { from, until } = dates;
  const error = datesError(dates);
  return (
    <>
      <Field id="memory-valid-from" label="Use from" optional>
        <TextInput
          id="memory-valid-from"
          type="date"
          value={from}
          onChange={(event) => {
            onChange({ from: event.target.value, until });
          }}
        />
      </Field>
      <Field id="memory-valid-until" label="Use until" optional>
        <TextInput
          id="memory-valid-until"
          type="date"
          invalid={error !== undefined}
          value={until}
          onChange={(event) => {
            onChange({ from, until: event.target.value });
          }}
        />
      </Field>
    </>
  );
}

const NO_DATES: Dates = { from: "", until: "" };

export function AddMemoryForm(props: {
  isBusy: boolean;
  onAdd: (input: NewMemory) => Promise<boolean>;
}) {
  const { isBusy, onAdd } = props;
  const [content, setContent] = useState("");
  const [memoryType, setMemoryType] = useState<MemoryType>("semantic");
  const [dates, setDates] = useState<Dates>(NO_DATES);
  const dateError = datesError(dates);
  const isBlocked = content.trim() === "" || dateError !== undefined;
  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    const text = content.trim();
    if (isBlocked) return;
    const { from, until } = dates;
    const validFrom = dayInstant(from, "start");
    const validUntil = dayInstant(until, "end");
    if (await onAdd({ content: text, memoryType, validFrom, validUntil })) {
      setContent("");
      setDates(NO_DATES);
    }
  };
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
      <Field
        id="memory-content"
        label="Add a memory"
        help="Something Sage should remember about you."
      >
        <Textarea
          id="memory-content"
          rows={2}
          maxLength={MAX_MEMORY_LENGTH}
          value={content}
          onChange={(event) => {
            setContent(event.target.value);
          }}
        />
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field id="memory-type" label="Type">
          <select
            id="memory-type"
            value={memoryType}
            onChange={(event) => {
              const { value } = event.target;
              if (isMemoryType(value)) setMemoryType(value);
            }}
            className="h-8 rounded-sm border border-border-strong bg-surface px-2 text-base text-text [@media(pointer:coarse)]:h-[44px]"
          >
            {MEMORY_TYPE_VALUES.map((type) => (
              <option key={type} value={type}>
                {LABELS[type]}
              </option>
            ))}
          </select>
        </Field>
        <DateFields dates={dates} onChange={setDates} />
        <Button type="submit" variant="primary" loading={isBusy} disabled={isBlocked}>
          Add memory
        </Button>
      </div>
      {/* Below the row, so the fields stay aligned; the until field describes itself with it. */}
      {dateError === undefined ? null : (
        <p id="memory-valid-until-message" role="alert" className="text-sm text-danger-soft-fg">
          {dateError}
        </p>
      )}
    </form>
  );
}
