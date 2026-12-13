"use client";
/**
 * State and actions for the automation editor (design 04 section 15). A new automation is saved
 * as a draft first; Activate and Test run save pending changes before they act, so they always use
 * what the owner sees. Activate then asks to confirm with the estimate of the version just saved,
 * so nothing is turned on before its expected quota use is shown (AUT-6).
 * Public: useAutomationEditor, EditorAction, PendingActivation.
 */
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";
import type { AutomationDetail, AutomationEstimate } from "@/contracts/automations";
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
  activationError,
  checkForm,
  EMPTY_FORM,
  formFromDetail,
  type EditorForm,
  type FormCheck,
  type FormErrors,
} from "./editor-form";

export type EditorAction = "save" | "activate" | "pause" | "test";

/** A saved automation waiting for the owner to confirm activation, with its fresh estimate. */
export type PendingActivation = { id: string; estimate: AutomationEstimate };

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

/** Shows a failed write's reason as a toast; answers whether it failed. */
function useFailureToast(): (result: WriteResult) => boolean {
  const showToast = useToast();
  return (result) => {
    if (result.kind === "saved") return false;
    const { message } = result;
    showToast({ tone: "danger", title: message });
    return true;
  };
}

/** Activation after saving: ask with the fresh estimate, then act or leave the draft as it is. */
function useActivation(deps: {
  act: (action: EditorAction, id: string) => Promise<void>;
  settle: (id: string) => Promise<void>;
}) {
  const { act, settle } = deps;
  const showToast = useToast();
  const [pending, setPending] = useState<PendingActivation | null>(null);
  const [isActivating, setActivating] = useState(false);

  /** Reads the estimate of what was just saved, so the confirmation shows the current version. */
  const ask = async (id: string) => {
    const loaded = await fetchAutomation(id);
    if (loaded.kind !== "loaded") {
      showToast({ tone: "danger", title: "Could not load the estimate. Try again." });
      await settle(id);
      return;
    }
    const { value } = loaded;
    setPending({ id, estimate: value.estimate });
  };

  const confirm = async () => {
    if (pending === null) return;
    const { id } = pending;
    setActivating(true);
    try {
      await act("activate", id);
    } finally {
      setActivating(false);
      setPending(null);
    }
  };

  /** Not activated: a new automation still opens as its saved draft. */
  const cancel = () => {
    if (pending === null) return;
    const { id } = pending;
    setPending(null);
    void settle(id);
  };

  return {
    pending,
    isActivating,
    askToActivate: ask,
    confirmActivation: () => void confirm(),
    cancelActivation: cancel,
  };
}

/**
 * What stops a save: the form's own errors, and for Activate a permission it needs that is off, so
 * nothing is saved or asked while one is missing (ADR-119).
 */
function blockingErrors(check: FormCheck, blocked: string | undefined): FormErrors {
  const errors: FormErrors = "errors" in check ? { ...check.errors } : {};
  return blocked === undefined ? errors : { ...errors, permissions: blocked };
}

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

  const failed = useFailureToast();

  /** Saves pending changes; answers with the automation's id, or undefined when it failed. */
  const saveIfNeeded = async (action: EditorAction): Promise<string | undefined> => {
    const check = checkForm(form);
    const found = blockingErrors(check, action === "activate" ? activationError(form) : undefined);
    setErrors(found);
    if (check.kind === "invalid" || Object.keys(found).length > 0) return undefined;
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

  const { askToActivate, ...activation } = useActivation({ act, settle });

  const run = async (action: EditorAction) => {
    setBusy(action);
    setTestPreview(null);
    try {
      const id = await saveIfNeeded(action);
      if (id === undefined) return;
      await (action === "activate" ? askToActivate(id) : act(action, id));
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
    ...activation,
  };
}
