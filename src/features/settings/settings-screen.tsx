"use client";
/**
 * Settings (design 04 section 21): Profile and Notifications (ACC-4), Sessions and security (ACC-3), the Autonomy section (PRO-4):
 * Data export and deletion (ACC-5, ACC-6), the level as a radio list that saves at once and says "Saved", and the muted suggestions with a
 * way to unmute each; and the sites and tools background work may use (ADV-3).
 * Public: SettingsScreen.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { RadioList } from "@/components/ui/controls";
import { Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { AutonomyLevel, Suggestion } from "@/contracts/suggestions";
import { LoadView } from "@/features/shell/load-view";
import { BrowserSitesCard } from "./browser-sites-card";
import { BackupCard, DataCard } from "./data-card";
import { DeleteAccountCard, DeleteCategoriesCard } from "./data-delete-cards";
import { NotificationsSection } from "./notifications-section";
import { ProfileCard } from "./profile-card";
import { SessionsCard } from "./sessions-card";
import { ChatToolsCard, SandboxToolsCard } from "./tool-switches-card";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import {
  decide,
  fetchAutonomy,
  fetchMutedSuggestions,
  saveAutonomy,
} from "@/features/suggestions/api";
import {
  REMOVAL_FALLBACK,
  useFocusAfterRemoval,
} from "@/features/suggestions/use-focus-after-removal";

const FOCUS_RING = "rounded-sm focus-ring";

const AUTONOMY_OPTIONS = [
  {
    value: "suggest_only",
    label: "Suggest only",
    description:
      "Sage shows suggestions on Home and waits for you to choose Do it, Dismiss or Mute.",
  },
  {
    value: "act_low_risk",
    label: "Act on low-risk internal items",
    description:
      "Each day Sage may act on up to three suggestions inside Sage, such as adding a task or raising its priority. It never sends, deletes or approves anything for you.",
  },
] as const satisfies readonly { value: AutonomyLevel; label: string; description: string }[];

function AutonomyCard() {
  const load = useCallback(() => fetchAutonomy(), []);
  const { view, reload, update } = useLoad(load);
  const [isSaving, setIsSaving] = useState(false);
  const toast = useToast();
  // One save at a time, so the level on screen is always the one the server kept.
  const change = async (autonomy: AutonomyLevel, confirmed: AutonomyLevel) => {
    setIsSaving(true);
    update(() => ({ autonomy }));
    const isSaved = await saveAutonomy(autonomy);
    if (!isSaved) update(() => ({ autonomy: confirmed }));
    setIsSaving(false);
    toast(
      isSaved ? { tone: "success", title: "Saved" } : { tone: "danger", title: "Could not save" },
    );
  };
  return (
    <Card
      title="Autonomy"
      description="How much Sage may do on its own. Sensitive actions always wait for your approval."
    >
      <LoadView view={view} what="the autonomy level" onRetry={() => void reload()}>
        {({ autonomy }) => (
          <div aria-busy={isSaving}>
            <RadioList
              label="Autonomy level"
              options={AUTONOMY_OPTIONS}
              value={autonomy}
              activation="manual"
              onChange={(level) => {
                if (level !== autonomy && !isSaving) void change(level, autonomy);
              }}
            />
          </div>
        )}
      </LoadView>
    </Card>
  );
}

function MutedItem(props: { suggestion: Suggestion; onUnmute: (id: string) => Promise<void> }) {
  const { suggestion, onUnmute } = props;
  const { id, title, reason } = suggestion;
  const [isBusy, setIsBusy] = useState(false);
  return (
    <li
      tabIndex={-1}
      className={`flex min-w-0 flex-col gap-2 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between ${FOCUS_RING}`}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium break-words">{title}</p>
        <p className="text-sm break-words text-muted">{reason}</p>
      </div>
      <Button
        size="sm"
        variant="ghost"
        className="self-start sm:self-center"
        loading={isBusy}
        aria-label={`Unmute: ${title}`}
        onClick={() => {
          setIsBusy(true);
          void onUnmute(id).finally(() => {
            setIsBusy(false);
          });
        }}
      >
        Unmute
      </Button>
    </li>
  );
}

function MutedCard() {
  const load = useCallback(() => fetchMutedSuggestions(), []);
  const { view, reload } = useLoad(load);
  const toast = useToast();
  const { containerRef, track } = useFocusAfterRemoval(loadedValue(view)?.items);
  const unmute = async (id: string) => {
    track(id);
    const result = await decide(id, "unmute");
    toast(
      result === undefined
        ? { tone: "danger", title: "Could not unmute. Showing the latest." }
        : { tone: "success", title: "Unmuted. Sage may suggest it again if it still applies." },
    );
    await reload();
  };
  return (
    <Card
      title="Muted suggestions"
      description="Muted suggestions stay hidden until you unmute them."
    >
      <div ref={containerRef} className="contents">
        <LoadView view={view} what="muted suggestions" onRetry={() => void reload()}>
          {({ items }) =>
            items.length === 0 ? (
              <p tabIndex={-1} {...REMOVAL_FALLBACK} className={`text-sm text-muted ${FOCUS_RING}`}>
                Nothing is muted.
              </p>
            ) : (
              <ul data-removal-list aria-label="Muted suggestions" className="flex flex-col">
                {items.map((suggestion) => (
                  <MutedItem key={suggestion.id} suggestion={suggestion} onUnmute={unmute} />
                ))}
              </ul>
            )
          }
        </LoadView>
      </div>
    </Card>
  );
}

export function SettingsScreen() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <ProfileCard />
      <SessionsCard />
      <h2 id="notifications" className="mt-2 text-lg font-semibold">
        Notifications
      </h2>
      <NotificationsSection />
      <AutonomyCard />
      <MutedCard />
      <h2 id="chat-tools" className="mt-2 text-lg font-semibold">
        Chat
      </h2>
      <ChatToolsCard />
      <h2 id="background-work" className="mt-2 text-lg font-semibold">
        Background work
      </h2>
      <BrowserSitesCard />
      <SandboxToolsCard />
      <h2 id="data" className="mt-2 scroll-mt-4 text-lg font-semibold">
        Data
      </h2>
      <DataCard />
      <BackupCard />
      <DeleteCategoriesCard />
      <DeleteAccountCard />
    </div>
  );
}
