"use client";
/**
 * Daily briefing card on Home (design 04, section 3; BRF-1 to BRF-4). Responsibility: the summary,
 * then each section's items as source chips that open their record, the suggested focus, and the
 * sources that could not be read. Regenerate replaces today's briefing; before the first one the
 * card offers Generate now. On phones the card shows the summary with "Read briefing" to expand
 * (design 06, Home). Titles from outside Sage are text only and marked as external content.
 * Public: BriefingSection.
 */
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { SourceChip, type SourceKind } from "@/components/ui/source-chip";
import { useToast } from "@/components/ui/toast";
import type { Briefing } from "@/contracts/briefings";
import { LoadView as LoadViewBlock } from "@/features/shell/load-view";
import { loadedValue, type LoadView } from "@/features/shell/use-load";
import { generateBriefing, type LatestBriefing } from "./briefing-api";
import { HomeCard } from "./home-card";
import { CardEmpty } from "./sections";

type Item = Briefing["content"]["focus"][number];
type Section = Briefing["content"]["sections"][number];

const CHIP_KIND: Readonly<Record<Item["source"], SourceKind>> = {
  calendar: "calendar",
  tasks: "task",
  mail: "email",
  github: "repository",
  work: "activity",
  projects: "project",
};

function ItemRow({ item }: { item: Item }) {
  const { source, title, href, detail } = item;
  return (
    <li className="flex min-w-0 flex-col gap-0.5">
      <SourceChip kind={CHIP_KIND[source]} title={title} href={href} />
      <span className="text-sm text-muted">{detail}</span>
    </li>
  );
}

function SectionBlock({ section }: { section: Section }) {
  const { title, items, note } = section;
  const hasExternal = items.some(({ external }) => external);
  return (
    // Not a landmark: Home already has regions named like some sections ("Running work").
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {hasExternal ? <p className="text-xs text-muted">From external content</p> : null}
      {items.length === 0 ? null : (
        <ul className="flex flex-col gap-2" aria-label={title}>
          {items.map((item) => (
            <ItemRow key={item.key} item={item} />
          ))}
        </ul>
      )}
      {note === null ? null : <p className="text-sm text-muted">{note}</p>}
    </div>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function BriefingBody({ briefing, today }: { briefing: Briefing; today: string }) {
  const [isOpen, setOpen] = useState(false);
  const bodyId = useId();
  const { content, generatedAt } = briefing;
  const { summary, sections, focus, from } = content;
  const focusSection: Section = {
    ...{ id: "focus", title: "Suggested focus", items: focus },
    note: focus.length === 0 ? "Nothing stands out today." : null,
  };
  const made = new Date(generatedAt);
  const when =
    from === today
      ? `Made at ${timeFormat.format(made)}`
      : `From ${dateFormat.format(made)}. Regenerate for today.`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-sm">{summary}</p>
        <p className="font-mono text-xs text-muted">{when}</p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        className="self-start lg:hidden"
        aria-expanded={isOpen}
        aria-controls={bodyId}
        onClick={() => {
          setOpen((open) => !open);
        }}
      >
        {isOpen ? "Hide briefing" : "Read briefing"}
      </Button>
      <div
        id={bodyId}
        className={`grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 ${isOpen ? "grid" : "hidden lg:grid"}`}
      >
        {[...sections, focusSection].map((section) => (
          <SectionBlock key={section.id} section={section} />
        ))}
      </div>
    </div>
  );
}

function useGenerate(onDone: () => Promise<void>) {
  const toast = useToast();
  const [isBusy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const result = await generateBriefing("daily");
    setBusy(false);
    if (result.ok) {
      await onDone();
      return;
    }
    const { status } = result;
    toast({
      tone: "danger",
      title:
        status === 429
          ? "Too many briefings for now. Try again later."
          : "Could not make the briefing. Try again.",
    });
  };
  return { isBusy, run };
}

/** `today` is the owner's local date, so an older briefing can say it is not today's. */
export function BriefingSection(props: {
  view: LoadView<LatestBriefing>;
  onRetry: () => void;
  onChanged: () => Promise<void>;
  today: string;
}) {
  const { view, onRetry, onChanged, today } = props;
  const { isBusy, run } = useGenerate(onChanged);
  const hasBriefing = (loadedValue(view)?.briefing ?? null) !== null;
  return (
    <HomeCard
      id="briefing"
      title="Daily briefing"
      view={view}
      isWide
      actions={
        hasBriefing ? (
          <Button variant="ghost" size="sm" loading={isBusy} onClick={() => void run()}>
            Regenerate
          </Button>
        ) : undefined
      }
    >
      <LoadViewBlock view={view} what="the briefing" onRetry={onRetry}>
        {({ briefing }) =>
          briefing === null ? (
            <div className="flex flex-col items-start gap-3">
              <CardEmpty>
                No briefing yet. It gathers your schedule, due tasks, mail waiting for a reply,
                repository activity and running work.
              </CardEmpty>
              <Button variant="secondary" size="sm" loading={isBusy} onClick={() => void run()}>
                Generate now
              </Button>
            </div>
          ) : (
            <BriefingBody briefing={briefing} today={today} />
          )
        }
      </LoadViewBlock>
    </HomeCard>
  );
}
