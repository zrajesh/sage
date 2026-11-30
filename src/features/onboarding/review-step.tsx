"use client";
/** Onboarding step 5 (ONB-3): every proposed memory is confirmed, edited or dropped here. */
import { MAX_MEMORY_LENGTH } from "@/contracts/memory";
import type { Proposal } from "@/contracts/onboarding";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/controls";
import { Textarea } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/surface";

export type Draft = {
  key: string;
  content: string;
  memoryType: Proposal["memoryType"];
  project?: Proposal["project"];
  source: string;
  selected: boolean;
};

export function ReviewStep(props: { drafts: Draft[]; onChange: (next: Draft[]) => void }) {
  const { drafts, onChange } = props;
  if (drafts.length === 0) {
    return (
      <EmptyState
        title="Nothing to confirm"
        description="Sage will learn about you as you chat. You can add memories any time."
      />
    );
  }
  const patch = (key: string, change: Partial<Draft>) => {
    onChange(drafts.map((draft) => (draft.key === key ? { ...draft, ...change } : draft)));
  };
  return (
    <ul className="flex flex-col gap-3" aria-label="Proposed memories">
      {drafts.map(({ key, content, source, selected }) => (
        <li key={key} className="flex flex-col gap-2 rounded-md border border-border p-3">
          <div className="flex items-center justify-between gap-2">
            <Checkbox
              id={`keep-${key}`}
              label="Keep this memory"
              checked={selected}
              onChange={(checked) => {
                patch(key, { selected: checked });
              }}
            />
            <Badge tone={source === "You" ? "accent" : "neutral"}>{source}</Badge>
          </div>
          <Textarea
            id={`text-${key}`}
            aria-label="Memory text"
            rows={2}
            maxLength={MAX_MEMORY_LENGTH}
            disabled={!selected}
            value={content}
            onChange={(event) => {
              patch(key, { content: event.target.value });
            }}
          />
        </li>
      ))}
    </ul>
  );
}
