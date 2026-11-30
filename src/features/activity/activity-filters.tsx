"use client";
/**
 * Activity filters (design 04 section 17, design 06 section 5): status, source and date range,
 * inline on wider screens and in a sheet behind a "Filters" button on phones.
 * Public: ActivityFilterBar, activeFilterCount.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, Select, TextInput } from "@/components/ui/field";
import { NO_RUN_FILTERS, type RunFilters } from "./api";

const STATUS_OPTIONS: readonly { value: RunFilters["status"]; label: string }[] = [
  { value: "", label: "Any status" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "unfinished", label: "Running or waiting" },
];
const SOURCE_OPTIONS: readonly { value: RunFilters["source"]; label: string }[] = [
  { value: "", label: "Any source" },
  { value: "chat", label: "Chat" },
  { value: "background", label: "Background work" },
];

/** How many filters are set. */
export function activeFilterCount({ status, source, from, to }: RunFilters): number {
  return [status, source, from, to].filter((value) => value !== "").length;
}

type FiltersProps = { value: RunFilters; onChange: (value: RunFilters) => void };

function FilterFields({ value, onChange, idPrefix }: FiltersProps & { idPrefix: string }) {
  const { status, source, from, to } = value;
  return (
    <>
      <Field id={`${idPrefix}-status`} label="Status">
        <Select
          id={`${idPrefix}-status`}
          value={status}
          options={STATUS_OPTIONS}
          onChange={(next) => {
            onChange({ ...value, status: next });
          }}
        />
      </Field>
      <Field id={`${idPrefix}-source`} label="Source">
        <Select
          id={`${idPrefix}-source`}
          value={source}
          options={SOURCE_OPTIONS}
          onChange={(next) => {
            onChange({ ...value, source: next });
          }}
        />
      </Field>
      <Field id={`${idPrefix}-from`} label="From" optional>
        <TextInput
          id={`${idPrefix}-from`}
          type="date"
          value={from}
          max={to === "" ? undefined : to}
          onChange={(event) => {
            onChange({ ...value, from: event.target.value });
          }}
        />
      </Field>
      <Field id={`${idPrefix}-to`} label="To" optional>
        <TextInput
          id={`${idPrefix}-to`}
          type="date"
          value={to}
          min={from === "" ? undefined : from}
          onChange={(event) => {
            onChange({ ...value, to: event.target.value });
          }}
        />
      </Field>
    </>
  );
}

export function ActivityFilterBar(props: FiltersProps) {
  const { value, onChange } = props;
  const [isOpen, setOpen] = useState(false);
  const count = activeFilterCount(value);
  const close = () => {
    setOpen(false);
  };
  const clear = (
    <Button
      variant="ghost"
      disabled={count === 0}
      onClick={() => {
        onChange(NO_RUN_FILTERS);
      }}
    >
      Clear filters
    </Button>
  );
  return (
    <>
      <div className="hidden flex-wrap items-end gap-3 sm:flex" role="group" aria-label="Filters">
        <FilterFields value={value} onChange={onChange} idPrefix="activity-filter" />
        {count === 0 ? null : clear}
      </div>
      <div className="sm:hidden">
        <Button
          variant="secondary"
          size="sm"
          aria-haspopup="dialog"
          onClick={() => {
            setOpen(true);
          }}
        >
          {count === 0 ? "Filters" : `Filters (${count})`}
        </Button>
      </div>
      <Sheet open={isOpen} onClose={close} title="Filter activity">
        <div className="flex flex-col gap-4">
          <FilterFields value={value} onChange={onChange} idPrefix="activity-sheet-filter" />
          <div className="flex justify-between gap-2">
            {clear}
            <Button variant="primary" onClick={close}>
              Show activity
            </Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
