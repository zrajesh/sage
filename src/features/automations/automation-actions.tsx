"use client";
/**
 * Row actions for an automation (design 04 section 14): Edit, Run now, Duplicate and Delete in a
 * dropdown menu, with a confirmation before deleting. Run now carries out the action for real once
 * (ADR-046); a duplicate is a draft copy, so it never runs until the owner activates it.
 * Public: AutomationMenu, useAutomationActions, DeleteAutomationDialog, runNowToast.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DropdownMenu } from "@/components/ui/menu";
import { useToast } from "@/components/ui/toast";
import type { AutomationSummary } from "@/contracts/automations";
import { resultValue } from "@/features/shell/load-result";
import {
  createAutomation,
  deleteAutomation,
  fetchAutomation,
  runAutomationNow,
  type WriteResult,
} from "./api";

type Target = Pick<AutomationSummary, "id" | "name">;

function toastFor(result: WriteResult, success: string) {
  switch (result.kind) {
    case "saved":
      return { tone: "success", title: success } as const;
    case "failed": {
      const { message } = result;
      return { tone: "danger", title: message } as const;
    }
  }
}

const RUN_NOW_TITLES: Record<string, string> = {
  completed: "Run completed",
  failed: "The run failed. See its runs for the reason.",
};

/** What to tell the owner after Run now or Retry. */
export function runNowToast(result: WriteResult) {
  if (result.kind === "failed") return toastFor(result, "");
  const { value } = result;
  const title = RUN_NOW_TITLES[value] ?? "Run started";
  return { tone: value === "failed" ? "danger" : "success", title } as const;
}

export function useAutomationActions(reload: () => Promise<void>) {
  const showToast = useToast();
  const runNow = async ({ id }: Target) => {
    showToast(runNowToast(await runAutomationNow(id)));
    await reload();
  };
  const [deleting, setDeleting] = useState<Target | undefined>(undefined);
  const duplicate = async ({ id, name }: Target) => {
    const source = resultValue(await fetchAutomation(id));
    if (source === undefined) {
      showToast({ tone: "danger", title: "Could not duplicate. Try again." });
      return;
    }
    const { trigger, action } = source;
    const result = await createAutomation({
      name: `${name} (copy)`.slice(0, 120),
      trigger,
      action,
    });
    showToast(toastFor(result, "Duplicated as a draft"));
    await reload();
  };
  const remove = async ({ id }: Target) => {
    setDeleting(undefined);
    showToast(toastFor(await deleteAutomation(id), "Automation deleted"));
    await reload();
  };
  return { deleting, setDeleting, duplicate, remove, runNow };
}

export function AutomationMenu(props: {
  automation: Target;
  onRunNow: (target: Target) => void;
  onDuplicate: (target: Target) => void;
  onDelete: (target: Target) => void;
}) {
  const { automation, onRunNow, onDuplicate, onDelete } = props;
  const { id, name } = automation;
  const router = useRouter();
  return (
    <DropdownMenu
      label={`More actions for ${name}`}
      items={[
        {
          label: "Edit",
          onSelect: () => {
            router.push(`/automations/${id}`);
          },
        },
        {
          label: "Run now",
          onSelect: () => {
            onRunNow(automation);
          },
        },
        {
          label: "Duplicate",
          onSelect: () => {
            onDuplicate(automation);
          },
        },
        {
          label: "Delete",
          isDestructive: true,
          onSelect: () => {
            onDelete(automation);
          },
        },
      ]}
    />
  );
}

export function DeleteAutomationDialog(props: {
  target: Target | undefined;
  onClose: () => void;
  onConfirm: (target: Target) => void;
}) {
  const { target, onClose, onConfirm } = props;
  return (
    <ConfirmDialog
      open={target !== undefined}
      onClose={onClose}
      title="Delete this automation?"
      description="It stops running and its run history is deleted. Tasks it already created are kept."
      confirmLabel="Delete automation"
      onConfirm={() => {
        if (target !== undefined) onConfirm(target);
      }}
    />
  );
}
