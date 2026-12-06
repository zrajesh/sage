"use client";
/**
 * State and actions for the automation editor (design 04 section 15). A new automation is saved
 * as a draft first; Activate and Test run save pending changes before they act, so they always use
 * what the owner sees. Public: useAutomationEditor, EditorAction.
 */
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";
import type { AutomationDetail } from "@/contracts/automations";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import {
  createAutomation,
  fetchAutomation,
  setAutomationStatus,
  testRunAutomation,
  updateAutomation,
  type WriteResult,
} from "./api";
import {
  checkForm,
  EMPTY_FORM,
  formFromDetail,
  type EditorForm,
  type FormErrors,
} from "./editor-form";

export type EditorAction = "save" | "activate" | "pause" | "test";

const NOT_LOADED = () =>
  Promise.resolve({ kind: "failed", requestId: null, status: null } as const);

function isSameForm(a: EditorForm, b: EditorForm): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function keyOf(detail: AutomationDetail | undefined): string {
  if (detail === undefined) return "";
  const { id, updatedAt } = detail;
  return `${id}:${updatedAt}`;
}

/** The saved automation and the form, which follows it whenever a new saved version arrives. */
function useEditorState(automationId: string | undefined, initialForm: EditorForm) {
  const load = useCallback(
    () => (automationId === undefined ? NOT_LOADED() : fetchAutomation(automationId)),
    [automationId],
  );
  const { view, reload } = useLoad(load, 0, automationId !== undefined);
  const detail = loadedValue(view);
  const [form, setForm] = useState<EditorForm>(initialForm);
  const [formKey, setFormKey] = useState("");
  const savedForm = detail === undefined ? undefined : formFromDetail(detail);
  const savedKey = keyOf(detail);
  if (savedForm !== undefined && savedKey !== formKey) {
    setFormKey(savedKey);
    setForm(savedForm);
  }
  const isDirty = savedForm === undefined || !isSameForm(form, savedForm);
  const change = (next: Partial<EditorForm>) => {
    setForm((was) => ({ ...was, ...next }));
  };
  return { view, reload, detail, form, isDirty, change };
}

const STATUS_DONE = { activate: "Automation is on", pause: "Automation paused" } as const;

/** `initialForm` is where a new automation starts: empty, or a template's form. */
export function useAutomationEditor(
  automationId: string | undefined,
  initialForm: EditorForm = EMPTY_FORM,
) {
  const router = useRouter();
  const showToast = useToast();
  const state = useEditorState(automationId, initialForm);
  const { reload, form, isDirty } = state;
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState<EditorAction | null>(null);
  const [testPreview, setTestPreview] = useState<string | null>(null);
  const [runsVersion, setRunsVersion] = useState(0);

  const failed = (result: WriteResult): boolean => {
    if (result.kind === "saved") return false;
    const { message } = result;
    showToast({ tone: "danger", title: message });
    return true;
  };

  /** Saves pending changes; answers with the automation's id, or undefined when it failed. */
  const saveIfNeeded = async (): Promise<string | undefined> => {
    const check = checkForm(form);
    if (check.kind === "invalid") {
      const { errors: found } = check;
      setErrors(found);
      return undefined;
    }
    setErrors({});
    if (automationId !== undefined && !isDirty) return automationId;
    const { body } = check;
    const isNew = automationId === undefined;
    const result = isNew
      ? await createAutomation(body)
      : await updateAutomation(automationId, body);
    if (failed(result)) return undefined;
    const { value } = result.kind === "saved" ? result : { value: "" };
    return isNew ? value : automationId;
  };

  const settle = async (id: string) => {
    if (automationId === undefined) router.replace(`/automations/${id}`);
    else await reload();
  };

  const act = async (action: EditorAction, id: string) => {
    if (action === "save") {
      showToast({ tone: "success", title: "Saved" });
    } else if (action === "test") {
      const result = await testRunAutomation(id);
      if (!failed(result) && result.kind === "saved") {
        const { value } = result;
        setTestPreview(value);
        showToast({
          tone: "success",
          title: "Test run done. Nothing was changed.",
          description: value,
        });
      }
      setRunsVersion((was) => was + 1);
    } else {
      const result = await setAutomationStatus(id, action === "activate" ? "active" : "paused");
      if (!failed(result)) showToast({ tone: "success", title: STATUS_DONE[action] });
    }
    await settle(id);
  };

  const run = async (action: EditorAction) => {
    setBusy(action);
    setTestPreview(null);
    try {
      const id = await saveIfNeeded();
      if (id !== undefined) await act(action, id);
    } finally {
      setBusy(null);
    }
  };

  return {
    ...state,
    errors,
    busy,
    testPreview,
    runsVersion,
    run: (action: EditorAction) => void run(action),
  };
}
