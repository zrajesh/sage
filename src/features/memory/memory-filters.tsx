"use client";
/**
 * Memory explorer filters (design 04 section 9, design 06 section 5): trust and status, inline on
 * wider screens and in a sheet behind a "Filters" button on phones. Project filtering arrives with
 * project records (phase 3, ADR-025).
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";

export type TrustFilter = "" | "owner_stated" | "observed" | "inferred";
export type StatusFilter = "active" | "expired";
export type MemoryFilters = { trust: TrustFilter; status: StatusFilter };

export const NO_FILTERS: MemoryFilters = { trust: "", status: "active" };

const TRUST_OPTIONS: readonly { value: TrustFilter; label: string }[] = [
  { value: "", label: "Any source" },
  { value: "owner_stated", label: "You said this" },
  { value: "observed", label: "Seen in your records" },
  { value: "inferred", label: "Sage inferred this" },
];
const STATUS_OPTIONS: readonly { value: StatusFilter; label: string }[] = [
  { value: "active", label: "In use" },
  { value: "expired", label: "Expired" },
];

/** How many filters differ from the defaults. */
export function activeFilterCount({ trust, status }: MemoryFilters): number {
  return (trust === "" ? 0 : 1) + (status === "active" ? 0 : 1);
}

type FiltersProps = { value: MemoryFilters; onChange: (value: MemoryFilters) => void };

function FilterFields({ value, onChange, idPrefix }: FiltersProps & { idPrefix: string }) {
  const { trust, status } = value;
  return (
    <>
      <Field id={`${idPrefix}-trust`} label="Source">
        <Select
          id={`${idPrefix}-trust`}
          value={trust}
          options={TRUST_OPTIONS}
          onChange={(next) => {
            onChange({ ...value, trust: next });
          }}
        />
      </Field>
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
    </>
  );
}

export function MemoryFilterBar(props: FiltersProps) {
  const { value, onChange } = props;
  const [isOpen, setOpen] = useState(false);
  const count = activeFilterCount(value);
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <div className="hidden flex-wrap items-end gap-3 sm:flex" role="group" aria-label="Filters">
        <FilterFields value={value} onChange={onChange} idPrefix="memory-filter" />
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
      <Sheet open={isOpen} onClose={close} title="Filter memories">
        <div className="flex flex-col gap-4">
          <FilterFields value={value} onChange={onChange} idPrefix="memory-sheet-filter" />
          <div className="flex justify-between gap-2">
            <Button
              variant="ghost"
              disabled={count === 0}
              onClick={() => {
                onChange(NO_FILTERS);
              }}
            >
              Clear filters
            </Button>
            <Button variant="primary" onClick={close}>
              Show memories
            </Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
