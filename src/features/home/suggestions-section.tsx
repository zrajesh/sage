/**
 * Home suggestions card (design 04 section 3; PRO-2, PRO-3): the top three suggestions, each with
 * why Sage suggests it and evidence chips that link to the records behind it. "Do it" accepts
 * (adds or changes a task), "Dismiss" hides it until its facts change, and the overflow menu mutes
 * it. Text that came from outside Sage is shown as text only. Public: SuggestionsSection.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu } from "@/components/ui/menu";
import { SourceChip, type SourceKind } from "@/components/ui/source-chip";
import { useToast } from "@/components/ui/toast";
import type { Suggestion, SuggestionDecision, SuggestionKind } from "@/contracts/suggestions";
import { LoadView as LoadViewBlock } from "@/features/shell/load-view";
import { loadedValue, type LoadView } from "@/features/shell/use-load";
import { decide } from "@/features/suggestions/api";
import {
  REMOVAL_FALLBACK,
  useFocusAfterRemoval,
} from "@/features/suggestions/use-focus-after-removal";
import { HomeCard } from "./home-card";

const SHOWN = 3;

const CHIP_KIND: Readonly<Record<SuggestionKind, SourceKind>> = {
  deadline_at_risk: "task",
  inactive_project: "project",
  unanswered_mail: "email",
  topic_changed: "document",
};

const DONE_TOAST: Readonly<Record<SuggestionDecision, string>> = {
  accept: "Done",
  dismiss: "Dismissed",
  mute: "Muted",
  unmute: "Unmuted",
};

function SuggestionItem(props: {
  suggestion: Suggestion;
  onDecide: (id: string, action: SuggestionDecision) => Promise<void>;
}) {
  const { suggestion, onDecide } = props;
  const { id, kind, title, reason, evidence, action } = suggestion;
  const [busy, setBusy] = useState<SuggestionDecision | null>(null);
  const run = (choice: SuggestionDecision) => {
    if (busy !== null) return;
    setBusy(choice);
    void onDecide(id, choice).finally(() => {
      setBusy(null);
    });
  };
  return (
    <li
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-2 rounded-sm border-b border-border pb-3 last:border-b-0 last:pb-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
    >
      <p className="text-sm font-medium break-words">{title}</p>
      <p className="text-sm text-muted break-words">{reason}</p>
      <ul aria-label="Evidence" className="flex flex-wrap gap-x-2 gap-y-1">
        {evidence.map(({ label, detail, href, external }, index) => (
          <li key={`${String(index)}-${href}`} className="min-w-0 max-w-full">
            <SourceChip
              kind={external && kind === "topic_changed" ? "page" : CHIP_KIND[kind]}
              title={label}
              href={href}
              {...(detail.length > 0 && detail !== href ? { detail } : {})}
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          loading={busy === "accept"}
          disabled={busy !== null}
          aria-describedby={`suggestion-action-${id}`}
          onClick={() => {
            run("accept");
          }}
        >
          Do it
        </Button>
        <Button
          size="sm"
          variant="ghost"
          loading={busy === "dismiss"}
          disabled={busy !== null}
          onClick={() => {
            run("dismiss");
          }}
        >
          Dismiss
        </Button>
        <DropdownMenu
          label={`More actions for: ${title}`}
          items={[
            {
              label: "Mute this suggestion",
              onSelect: () => {
                run("mute");
              },
            },
          ]}
        />
        <span id={`suggestion-action-${id}`} className="basis-full text-xs text-muted">
          {action}
        </span>
      </div>
    </li>
  );
}

export function SuggestionsSection(props: {
  view: LoadView<{ items: Suggestion[] }>;
  onRetry: () => void;
  onChanged: () => Promise<void>;
}) {
  const { view, onRetry, onChanged } = props;
  const toast = useToast();
  const { containerRef, track } = useFocusAfterRemoval(loadedValue(view)?.items);
  const onDecide = async (id: string, action: SuggestionDecision) => {
    track(id);
    const result = await decide(id, action);
    toast(
      result === undefined
        ? { tone: "danger", title: "That suggestion changed. Showing the latest." }
        : { tone: "success", title: DONE_TOAST[action] },
    );
    await onChanged();
  };
  return (
    <HomeCard id="suggestions" title="Suggestions" view={view}>
      <div ref={containerRef} className="contents">
        <LoadViewBlock view={view} what="suggestions" onRetry={onRetry}>
          {({ items }) =>
            items.length === 0 ? (
              <p
                tabIndex={-1}
                {...REMOVAL_FALLBACK}
                className="rounded-sm text-sm text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                No suggestions right now. Sage checks your tasks, projects, mail and watched topics
                each day.
              </p>
            ) : (
              <ul data-removal-list aria-label="Suggestions" className="flex flex-col gap-3">
                {items.slice(0, SHOWN).map((suggestion) => (
                  <SuggestionItem key={suggestion.id} suggestion={suggestion} onDecide={onDecide} />
                ))}
              </ul>
            )
          }
        </LoadViewBlock>
      </div>
    </HomeCard>
  );
}
