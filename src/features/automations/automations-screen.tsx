"use client";
/**
 * Automations (design 04 section 14; design 06): a table with an on switch and a row menu per
 * automation on wide screens, cards on narrow ones. Turning the switch on first shows the saved
 * version's estimate and activates (plans runs) only after "Turn on" (AUT-6, ADR-112); off pauses
 * at once. While there are few automations, a templates strip follows the list.
 * Public: AutomationsScreen.
 */
import Link from "next/link";
import { useCallback, useState } from "react";
import { Switch } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type { AutomationSummary } from "@/contracts/automations";
import { LoadView, RefreshIndicator } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { fetchAutomation, fetchAutomations, setAutomationStatus } from "./api";
import { AutomationMenu, DeleteAutomationDialog, useAutomationActions } from "./automation-actions";
import { ActivateDialog } from "./editor-summary";
import { formatRunTime } from "./format";
import { RunStatusPill } from "./run-status-pill";
import { FEW_AUTOMATIONS } from "./templates";
import { TemplatesStrip } from "./templates-strip";
import type { PendingActivation } from "./use-automation-editor";

type Target = Pick<AutomationSummary, "id" | "name">;
type MenuHandlers = {
  onRunNow: (target: Target) => void;
  onDuplicate: (target: Target) => void;
  onDelete: (target: Target) => void;
};
type RowProps = MenuHandlers & {
  automation: AutomationSummary;
  onToggle: (on: boolean) => void;
  busy: boolean;
};

function NextRun({ automation }: { automation: AutomationSummary }) {
  const { status, nextRunAt, pausedReason } = automation;
  if (pausedReason === "repeated_failures") return <>Paused after 3 failures</>;
  if (status !== "active") return <>{status === "draft" ? "Draft" : "Paused"}</>;
  return <>{nextRunAt === null ? "Planning" : formatRunTime(nextRunAt)}</>;
}

function LastRun({ automation }: { automation: AutomationSummary }) {
  const { lastRun } = automation;
  if (lastRun === null) return <span className="text-muted">Not run yet</span>;
  return <RunStatusPill status={lastRun.status} />;
}

function AutomationRow({ automation, onToggle, busy, ...menu }: RowProps) {
  const { id, name, schedulePreview, status } = automation;
  return (
    <tr className="border-t border-border hover:bg-surface-2">
      <td className="px-3 py-2">
        <Link
          href={`/automations/${id}`}
          className="font-medium hover:underline coarse:inline-flex coarse:min-h-tap coarse:items-center"
        >
          {name}
        </Link>
      </td>
      <td className="px-3 py-2 text-muted">{schedulePreview}</td>
      <td className="px-3 py-2 text-muted">
        <NextRun automation={automation} />
      </td>
      <td className="px-3 py-2">
        <LastRun automation={automation} />
      </td>
      <td className="px-3 py-2">
        <Switch
          label={`${name} on`}
          checked={status === "active"}
          disabled={busy}
          isLabelHidden
          onChange={onToggle}
        />
      </td>
      <td className="px-1 py-1 text-right">
        <AutomationMenu automation={automation} {...menu} />
      </td>
    </tr>
  );
}

function AutomationCard({ automation, onToggle, busy, ...menu }: RowProps) {
  const { id, name, schedulePreview, status } = automation;
  return (
    <li className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/automations/${id}`}
          className="min-w-0 py-2 text-base font-semibold break-words coarse:min-h-tap"
        >
          {name}
        </Link>
        <AutomationMenu automation={automation} {...menu} />
      </div>
      <p className="text-sm text-muted">{schedulePreview}</p>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>
          Next: <NextRun automation={automation} />
        </span>
        <LastRun automation={automation} />
      </p>
      <Switch label="On" checked={status === "active"} disabled={busy} onChange={onToggle} />
    </li>
  );
}

function AutomationList(
  props: MenuHandlers & {
    items: readonly AutomationSummary[];
    busyId: string | null;
    onToggle: (id: string, on: boolean) => void;
  },
) {
  const { items, busyId, onToggle, ...menu } = props;
  if (items.length === 0) {
    return (
      <EmptyState
        title="Automations run work on a schedule"
        description="Create one, or start from a template below."
      />
    );
  }
  const toggleOf = (id: string) => (on: boolean) => {
    onToggle(id, on);
  };
  return (
    <>
      <table className="hidden w-full text-left text-sm md:table">
        <thead className="text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Name</th>
            <th className="px-3 py-2 font-medium">When</th>
            <th className="px-3 py-2 font-medium">Next run</th>
            <th className="px-3 py-2 font-medium">Last run</th>
            <th className="px-3 py-2 font-medium">On</th>
            <th className="px-1 py-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((automation) => (
            <AutomationRow
              key={automation.id}
              automation={automation}
              busy={busyId === automation.id}
              onToggle={toggleOf(automation.id)}
              {...menu}
            />
          ))}
        </tbody>
      </table>
      <ul aria-label="Automations" className="flex flex-col gap-3 md:hidden">
        {items.map((automation) => (
          <AutomationCard
            key={automation.id}
            automation={automation}
            busy={busyId === automation.id}
            onToggle={toggleOf(automation.id)}
            {...menu}
          />
        ))}
      </ul>
    </>
  );
}

/** The list's switch: off pauses at once; on asks first with the saved version's estimate. */
function useToggle(reload: () => Promise<void>) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingActivation | null>(null);
  const showToast = useToast();
  const setStatus = async (id: string, status: "active" | "paused") => {
    setBusyId(id);
    const result = await setAutomationStatus(id, status);
    setBusyId(null);
    if ("message" in result) showToast({ tone: "danger", title: result.message });
    await reload();
  };
  const askToTurnOn = async (id: string) => {
    setBusyId(id);
    const loaded = await fetchAutomation(id);
    setBusyId(null);
    if (loaded.kind !== "loaded") {
      showToast({ tone: "danger", title: "Could not load the estimate. Try again." });
      await reload();
      return;
    }
    const { value } = loaded;
    setPending({ id, estimate: value.estimate });
  };
  const confirm = async () => {
    if (pending === null) return;
    await setStatus(pending.id, "active");
    setPending(null);
  };
  return {
    busyId,
    pending,
    toggle: (id: string, on: boolean) => void (on ? askToTurnOn(id) : setStatus(id, "paused")),
    confirm: () => void confirm(),
    cancel: () => {
      setPending(null);
    },
  };
}

export function AutomationsScreen() {
  const { view, reload } = useLoad(useCallback(() => fetchAutomations(), []));
  const { busyId, pending, toggle, confirm, cancel } = useToggle(reload);
  const { deleting, setDeleting, duplicate, remove, runNow } = useAutomationActions(reload);
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold">Automations</h1>
        <RefreshIndicator view={view} />
        <Link
          href="/automations/new"
          className="ml-auto inline-flex h-7 items-center rounded-md bg-accent px-2.5 text-sm font-medium text-accent-fg hover:bg-accent-hover focus-ring coarse:min-h-tap"
        >
          New automation
        </Link>
      </div>
      <LoadView view={view} what="automations" onRetry={() => void reload()}>
        {(items) => (
          <>
            <AutomationList
              items={items}
              busyId={busyId}
              onToggle={toggle}
              onRunNow={(target) => void runNow(target)}
              onDuplicate={(target) => void duplicate(target)}
              onDelete={setDeleting}
            />
            {items.length < FEW_AUTOMATIONS ? <TemplatesStrip /> : null}
          </>
        )}
      </LoadView>
      <DeleteAutomationDialog
        target={deleting}
        onClose={() => {
          setDeleting(undefined);
        }}
        onConfirm={(target) => void remove(target)}
      />
      <ActivateDialog
        pending={pending}
        isActivating={pending !== null && busyId === pending.id}
        onConfirm={confirm}
        onCancel={cancel}
      />
    </div>
  );
}
