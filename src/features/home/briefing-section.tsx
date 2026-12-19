"use client";
/**
 * Daily briefing card on Home (design 04, section 3; BRF-1 to BRF-4). Responsibility: the summary,
 * then each section's items as source chips that open their record, the suggested focus, and the
 * sources that could not be read. Regenerate replaces today's briefing; before the first one the
 * card offers Generate now. On phones the card shows the summary with "Read briefing" to expand
 * (design 06, Home). Titles from outside Sage are text only and marked as external content.
 * "Today" and "This week" switch between the daily briefing and the weekly review (BRF-2). Before
 * the first one, the card says when a scheduled one arrives. "Open briefing" opens the briefing page,
 * which shows the same card in full at every width. Public: BriefingSection.
 */
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import { SourceChip, type SourceKind } from "@/components/ui/source-chip";
import { useToast } from "@/components/ui/toast";
import type { Briefing, BriefingKind } from "@/contracts/briefings";
import { LoadView as LoadViewBlock } from "@/features/shell/load-view";
import { useHydrated } from "@/features/shell/use-hydrated";
import { loadedValue, type LoadView } from "@/features/shell/use-load";
import { generateBriefing, type LatestBriefing } from "./briefing-api";
import { arrivalText, pendingArrivalText } from "./briefing-arrival";
import { CardLink, HomeCard } from "./home-card";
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

type KindText = {
  title: string;
  quietFocus: string;
  stale: string;
  empty: string;
  toast: { limit: string; failed: string };
};

const KIND_TEXT: Readonly<Record<BriefingKind, KindText>> = {
  daily: {
    title: "Daily briefing",
    quietFocus: "Nothing stands out today.",
    stale: "Regenerate for today.",
    empty:
      "No briefing yet. It gathers your schedule, due tasks, mail waiting for a reply, repository activity and running work.",
    toast: {
      limit: "Too many briefings for now. Try again later.",
      failed: "Could not make the briefing. Try again.",
    },
  },
  weekly: {
    title: "Weekly review",
    quietFocus: "Nothing stands out for next week.",
    stale: "Regenerate for this week.",
    empty:
      "No weekly review yet. It lists the last seven days' completed and slipped work, project movement and next week's priorities.",
    toast: {
      limit: "Too many reviews for now. Try again later.",
      failed: "Could not make the review. Try again.",
    },
  },
};

const KIND_OPTIONS: readonly { value: BriefingKind; label: string }[] = [
  { value: "daily", label: "Today" },
  { value: "weekly", label: "This week" },
];

function BriefingBody(props: { briefing: Briefing; today: string; isFull: boolean }) {
  const { briefing, today, isFull } = props;
  const [isOpen, setOpen] = useState(false);
  const bodyId = useId();
  const { content, generatedAt } = briefing;
  const { summary, sections, focus, kind, to } = content;
  const { quietFocus, stale } = KIND_TEXT[kind];
  const focusSection: Section = {
    ...{ id: "focus", title: "Suggested focus", items: focus },
    note: focus.length === 0 ? quietFocus : null,
  };
  const made = new Date(generatedAt);
  // Times follow the browser's time zone and locale, so they appear once the page is interactive.
  const isHydrated = useHydrated();
  // A briefing covers one day and a review ends on the day it was made, so both end today when current.
  const when =
    to === today
      ? isHydrated
        ? `Made at ${timeFormat.format(made)}`
        : "Made today"
      : `From ${isHydrated ? dateFormat.format(made) : to}. ${stale}`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-sm">{summary}</p>
        <p className="font-mono text-xs text-muted">{when}</p>
      </div>
      {isFull ? null : (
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
      )}
      <div
        id={bodyId}
        className={`grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 ${isOpen || isFull ? "grid" : "hidden lg:grid"}`}
      >
        {[...sections, focusSection].map((section) => (
          <SectionBlock key={section.id} section={section} />
        ))}
      </div>
    </div>
  );
}

function useGenerate(kind: BriefingKind, onDone: () => Promise<void>) {
  const toast = useToast();
  const [isBusy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const result = await generateBriefing(kind);
    setBusy(false);
    if (result.ok) {
      await onDone();
      return;
    }
    const { status } = result;
    const { limit, failed } = KIND_TEXT[kind].toast;
    toast({ tone: "danger", title: status === 429 ? limit : failed });
  };
  return { isBusy, run };
}

function EmptyBriefing(props: {
  kind: BriefingKind;
  nextScheduledAt: string | null;
  isBusy: boolean;
  onGenerate: () => void;
}) {
  const { kind, nextScheduledAt, isBusy, onGenerate } = props;
  // The arrival time follows the browser's clock and time zone, so it appears once interactive.
  const isHydrated = useHydrated();
  const text =
    nextScheduledAt === null
      ? KIND_TEXT[kind].empty
      : isHydrated
        ? arrivalText({ kind, next: new Date(nextScheduledAt), now: new Date() })
        : pendingArrivalText(kind);
  return (
    <div className="flex flex-col items-start gap-3">
      <CardEmpty>{text}</CardEmpty>
      <Button variant="secondary" size="sm" loading={isBusy} onClick={onGenerate}>
        Generate now
      </Button>
    </div>
  );
}

/**
 * `today` is the owner's local date, so an older briefing can say it is not today's. `isFull` is
 * the briefing page: every section shows at every width and there is no link to open it.
 */
export function BriefingSection(props: {
  view: LoadView<LatestBriefing>;
  kind: BriefingKind;
  onKindChange: (kind: BriefingKind) => void;
  onRetry: () => void;
  onChanged: () => Promise<void>;
  today: string;
  isFull?: boolean;
}) {
  const { view, kind, onKindChange, onRetry, onChanged, today, isFull = false } = props;
  const { isBusy, run } = useGenerate(kind, onChanged);
  const { title } = KIND_TEXT[kind];
  const hasBriefing = (loadedValue(view)?.briefing ?? null) !== null;
  return (
    <HomeCard
      id="briefing"
      title={title}
      view={view}
      isWide
      actions={
        <>
          {hasBriefing ? (
            <Button variant="ghost" size="sm" loading={isBusy} onClick={() => void run()}>
              Regenerate
            </Button>
          ) : null}
          {isFull ? null : <CardLink href={`/briefing?kind=${kind}`}>Open briefing</CardLink>}
        </>
      }
    >
      <div className="mb-4">
        <SegmentedControl
          label="Briefing period"
          options={KIND_OPTIONS}
          value={kind}
          onChange={onKindChange}
        />
      </div>
      <LoadViewBlock view={view} what="the briefing" onRetry={onRetry}>
        {({ briefing, nextScheduledAt }) =>
          briefing === null ? (
            <EmptyBriefing
              kind={kind}
              nextScheduledAt={nextScheduledAt}
              isBusy={isBusy}
              onGenerate={() => void run()}
            />
          ) : (
            <BriefingBody briefing={briefing} today={today} isFull={isFull} />
          )
        }
      </LoadViewBlock>
    </HomeCard>
  );
}
