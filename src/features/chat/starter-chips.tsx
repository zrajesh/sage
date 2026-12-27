"use client";
/**
 * Starters for an empty chat (design 04 section 5, ADR-177): four suggestions from the owner's
 * tasks and projects, each sending its prompt, and "Research…", which opens the research start
 * dialog (design 04, 13). Without the suggestions (still loading or failed) only Research shows.
 */
import { useEffect, useState } from "react";
import { chatStartersSchema, type ChatStarters } from "@/contracts/chat";
import { Button } from "@/components/ui/button";
import { useOverlays } from "@/features/shell/overlay-context";
import { loadJson, resultValue } from "@/features/shell/load-result";

type Starter = ChatStarters["starters"][number];

function useStarters(): Starter[] {
  const [starters, setStarters] = useState<Starter[]>([]);
  useEffect(() => {
    let isCurrent = true;
    void loadJson("/api/v1/conversations/starters", chatStartersSchema).then((result) => {
      if (isCurrent) setStarters(resultValue(result)?.starters ?? []);
    });
    return () => {
      isCurrent = false;
    };
  }, []);
  return starters;
}

/** Suggestions are disabled while `onPick` is undefined (the chat cannot take a message). */
export function StarterChips({ onPick }: { onPick: ((prompt: string) => void) | undefined }) {
  const { show } = useOverlays();
  const starters = useStarters();
  return (
    <div className="flex w-full max-w-[560px] min-w-0 flex-wrap justify-center gap-2">
      {starters.map(({ label, prompt }) => (
        <Button
          key={label}
          size="sm"
          className="max-w-full min-w-0"
          disabled={onPick === undefined}
          onClick={() => onPick?.(prompt)}
        >
          <span className="min-w-0 truncate">{label}</span>
        </Button>
      ))}
      <Button size="sm" onClick={show("research")}>
        Research…
      </Button>
    </div>
  );
}
