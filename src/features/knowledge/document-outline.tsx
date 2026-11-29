"use client";
/**
 * Document headings outline (design 04 section 12, design 06 section 5): a sticky panel beside the
 * reading column on extra-wide screens, and below that an "Outline" button that opens the same
 * list in a sheet. Choosing a heading closes the sheet and follows the passage link.
 */
import { useState } from "react";
import type { ReadingPassage } from "@/contracts/knowledge";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";

type OutlineItem = { chunkId: string; heading: string };

function outlineOf(passages: readonly ReadingPassage[]): OutlineItem[] {
  const seen = new Set<string>();
  return passages.flatMap(({ chunkId, heading }) => {
    if (heading === null || seen.has(heading)) return [];
    seen.add(heading);
    return [{ chunkId, heading }];
  });
}

function OutlineLinks({
  items,
  onFollow,
}: {
  items: readonly OutlineItem[];
  onFollow?: () => void;
}) {
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {items.map(({ chunkId, heading }) => (
        <li key={chunkId}>
          <a
            href={`#passage-${chunkId}`}
            onClick={onFollow}
            className="block break-words rounded-sm py-1 text-muted hover:text-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:py-3"
          >
            {heading}
          </a>
        </li>
      ))}
    </ul>
  );
}

export function OutlinePanel({ passages }: { passages: readonly ReadingPassage[] }) {
  const items = outlineOf(passages);
  if (items.length < 2) return null;
  return (
    <nav aria-label="Outline" className="sticky top-4 hidden w-56 shrink-0 self-start xl:block">
      <p className="mb-2 text-sm font-medium text-muted">On this page</p>
      <OutlineLinks items={items} />
    </nav>
  );
}

/** The outline button and sheet for screens narrower than the outline panel. */
export function OutlineSheetButton({ passages }: { passages: readonly ReadingPassage[] }) {
  const [isOpen, setOpen] = useState(false);
  const items = outlineOf(passages);
  if (items.length < 2) return null;
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className="xl:hidden"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
        }}
      >
        Outline
      </Button>
      <Sheet open={isOpen} onClose={close} title="On this page">
        <nav aria-label="Outline">
          <OutlineLinks items={items} onFollow={close} />
        </nav>
      </Sheet>
    </>
  );
}
