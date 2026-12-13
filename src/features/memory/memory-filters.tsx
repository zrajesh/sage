"use client";
/**
 * Memory explorer filters (design 04 section 9, design 06 section 5): trust, project and status,
 * inline on wider screens and in a sheet behind a "Filters" button on phones. The project list loads
 * once; while it loads or if it fails only "Any project" is offered (ADR-025).
 */
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import { useProjectOptions } from "@/features/tasks/use-project-options";

export type TrustFilter = "" | "owner_stated" | "observed" | "inferred";
export type StatusFilter = "active" | "expired";
/** `project` is a project ID, or "" for any project. */
export type MemoryFilters = { trust: TrustFilter; project: string; status: StatusFilter };

export const NO_FILTERS: MemoryFilters = { trust: "", project: "", status: "active" };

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
export function activeFilterCount({ trust, project, status }: MemoryFilters): number {
  return (trust === "" ? 0 : 1) + (project === "" ? 0 : 1) + (status === "active" ? 0 : 1);
}

type FiltersProps = { value: MemoryFilters; onChange: (value: MemoryFilters) => void };
type ProjectOption = { value: string; label: string };
type FieldsProps = FiltersProps & { idPrefix: string; projects: readonly ProjectOption[] };

function FilterFields({ value, onChange, idPrefix, projects }: FieldsProps) {
  const { trust, project, status } = value;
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
      <Field id={`${idPrefix}-project`} label="Project">
        <Select
          id={`${idPrefix}-project`}
          value={project}
          options={projects}
          onChange={(next) => {
            onChange({ ...value, project: next });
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
  const projectItems = useProjectOptions();
  const projects = useMemo(
    () => [
      { value: "", label: "Any project" },
      ...projectItems.map(({ id, name }) => ({ value: id, label: name })),
    ],
    [projectItems],
  );
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <div className="hidden flex-wrap items-end gap-3 sm:flex" role="group" aria-label="Filters">
        <FilterFields
          value={value}
          onChange={onChange}
          idPrefix="memory-filter"
          projects={projects}
        />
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
          <FilterFields
            value={value}
            onChange={onChange}
            idPrefix="memory-sheet-filter"
            projects={projects}
          />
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
