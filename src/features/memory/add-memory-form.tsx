"use client";
/** Form to add one memory. Memories typed here are marked as stated by the owner. */
import { useState, type SyntheticEvent } from "react";
import { MAX_MEMORY_LENGTH, MEMORY_TYPE_VALUES, type MemoryItem } from "@/contracts/memory";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";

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

export function AddMemoryForm(props: {
  isBusy: boolean;
  onAdd: (input: { content: string; memoryType: MemoryType }) => Promise<boolean>;
}) {
  const { isBusy, onAdd } = props;
  const [content, setContent] = useState("");
  const [memoryType, setMemoryType] = useState<MemoryType>("semantic");
  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    const text = content.trim();
    if (text === "") return;
    if (await onAdd({ content: text, memoryType })) setContent("");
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
        <Button type="submit" variant="primary" loading={isBusy} disabled={content.trim() === ""}>
          Add memory
        </Button>
      </div>
    </form>
  );
}
