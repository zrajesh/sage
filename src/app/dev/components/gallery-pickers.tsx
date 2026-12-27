"use client";
/** Gallery section for the combobox (dropdown and inside a popover). */
import { useState } from "react";
import { Combobox } from "@/components/ui/combobox";
import type { ComboboxOption } from "@/components/ui/combobox-options";
import { Popover } from "@/components/ui/popover";

const SAMPLE: ComboboxOption[] = [
  { value: "garden", label: "Garden" },
  { value: "garage", label: "Garage sale" },
  { value: "taxes", label: "Taxes" },
];

export function Pickers() {
  const [options, setOptions] = useState(SAMPLE);
  const [chosen, setChosen] = useState<ComboboxOption | null>(null);
  const create = (name: string) => {
    const option = { value: `new-${name}`, label: name };
    setOptions((list) => [...list, option]);
    setChosen(option);
  };
  const { value: chosenValue = null, label: chosenLabel = null } = chosen ?? {};
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        {/* The id association is the accessible link; nesting would break the layout. */}
        {/* eslint-disable-next-line jsx-a11y/label-has-for */}
        <label htmlFor="gal-project" className="text-sm font-medium text-text">
          Project
        </label>
        <Combobox
          id="gal-project"
          label="Project"
          placeholder="Search projects"
          options={options}
          value={chosenValue}
          onSelect={setChosen}
          createLabel={(name) => `Create project "${name}"`}
          onCreate={create}
        />
      </div>
      <p className="text-sm text-muted">Chosen: {chosenLabel ?? "none"}</p>
      <Popover
        title="Choose a project"
        trigger={chosenLabel ?? "No project"}
        triggerClassName="focus-ring inline-flex h-7 items-center rounded-sm bg-surface-2 px-2 text-sm text-text coarse:min-h-tap"
      >
        {(close) => (
          <Combobox
            id="gal-project-popover"
            label="Project"
            placeholder="Search projects"
            options={options}
            value={chosenValue}
            onSelect={(option) => {
              setChosen(option);
              close();
            }}
            isInline
            isFocusedOnMount
          />
        )}
      </Popover>
    </div>
  );
}
