"use client";
/**
 * Quick capture form (design 03 section 5, design 04 section 22): one text field, a type selector
 * (Note, Task, Ask Sage) and an optional project. Used by the overlay and the `/capture` page.
 * Ask Sage opens a new chat with the text in the composer, so nothing is sent until the owner
 * sends it. Text shared from another app is a "Message from another app" (design 04 section 13b)
 * and also offers Summarize and Draft a reply. Public: CaptureForm.
 */
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import { Field, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { createConversation, keepChatDraft } from "@/features/chat/start";
import { fetchProjects } from "@/features/projects/api";
import { resultValue } from "@/features/shell/load-result";
import { MAX_CAPTURE_LENGTH, type CaptureKind } from "./queue";
import { useCaptureOwner } from "./owner";
import { saveCapture, type SaveOutcome } from "./sync";
import { MessageAssistActions, MessageAssistPanel, useMessageAssist } from "./message-assist";

const KIND_OPTIONS = [
  { value: "note", label: "Note" },
  { value: "task", label: "Task" },
  { value: "ask", label: "Ask Sage" },
] as const;

const NO_PROJECT = "none";

type ProjectOption = { value: string; label: string };

function useProjectOptions(): ProjectOption[] {
  const [options, setOptions] = useState<ProjectOption[]>([]);
  useEffect(() => {
    let isCurrent = true;
    void fetchProjects("active").then((result) => {
      const items = resultValue(result) ?? [];
      if (isCurrent) setOptions(items.map(({ id, name }) => ({ value: id, label: name })));
    });
    return () => {
      isCurrent = false;
    };
  }, []);
  return options;
}

type Toast = ReturnType<typeof useToast>;

function announce(toast: Toast, outcome: SaveOutcome, kind: "note" | "task"): boolean {
  switch (outcome.kind) {
    case "sent":
      toast({ tone: "success", title: `${kind === "note" ? "Note" : "Task"} saved` });
      return true;
    case "queued":
      toast({
        tone: "neutral",
        title: "Saved on this device",
        description: "Will sync when online.",
      });
      return true;
    case "refused": {
      const { message } = outcome;
      toast({ tone: "danger", title: "Could not save", description: message });
      return false;
    }
    case "not_saved":
      toast({
        tone: "danger",
        title: "Could not save",
        description: "Storage on this device is full or blocked.",
      });
      return false;
  }
}

/** Saves the text as the chosen kind; true when it was saved (or handed to a chat). */
function useSubmit(onDone: () => void) {
  const router = useRouter();
  const toast = useToast();
  const ownerId = useCaptureOwner();
  return async (input: { kind: CaptureKind; text: string; projectId: string | null }) => {
    const { kind, text, projectId } = input;
    if (kind !== "ask") {
      const outcome = await saveCapture({ ownerId, kind, text, projectId });
      const isSaved = announce(toast, outcome, kind);
      if (isSaved) onDone();
      return isSaved;
    }
    const conversationId = await createConversation();
    if (conversationId === undefined) {
      toast({
        tone: "danger",
        title: "Could not start a chat",
        description: "Ask Sage needs a connection.",
      });
      return false;
    }
    keepChatDraft(conversationId, text);
    onDone();
    router.push(`/chat/${conversationId}`);
    return true;
  };
}

/** Summarize and Draft a reply beside Save, for text shared from another app. */
function withMessageActions(input: {
  assist: ReturnType<typeof useMessageAssist>;
  text: string;
  isPage: boolean;
  saveButton: ReactNode;
}): ReactNode {
  const { assist, text, isPage, saveButton } = input;
  const { state, run } = assist;
  return (
    <div className={isPage ? "flex flex-col gap-3" : "flex flex-wrap items-center gap-2"}>
      <MessageAssistActions
        state={state}
        isDisabled={text === ""}
        isWide={isPage}
        onRun={(action) => void run(action, text)}
      />
      {saveButton}
    </div>
  );
}

const noop = () => undefined;

type Props = {
  initialText?: string;
  /** The text was shared from another app: label it so and offer Summarize and Draft a reply. */
  isMessage?: boolean;
  /** `page` is the full-screen phone layout with a large field and a full-width Save. */
  layout: "dialog" | "page";
  /** Called once the capture was saved or handed to a chat (the dialog closes). */
  onDone?: () => void;
  /** Renders the buttons; the dialog puts them in its footer. */
  renderActions?: (actions: ReactNode) => ReactNode;
};

export function CaptureForm(props: Props) {
  const { initialText = "", isMessage = false, layout, onDone = noop, renderActions } = props;
  const [text, setText] = useState(initialText);
  const assist = useMessageAssist();
  const { state: assistState, clear: clearAssist } = assist;
  const [kind, setKind] = useState<CaptureKind>("note");
  const [project, setProject] = useState(NO_PROJECT);
  const [isSaving, setIsSaving] = useState(false);
  const projects = useProjectOptions();
  const submit = useSubmit(onDone);
  const id = useId();
  const trimmed = text.trim();
  const isPage = layout === "page";

  const save = async () => {
    if (trimmed === "" || isSaving) return;
    setIsSaving(true);
    try {
      const projectId = project === NO_PROJECT ? null : project;
      if (await submit({ kind, text: trimmed, projectId })) setText("");
    } finally {
      setIsSaving(false);
    }
  };

  const saveButton = (
    <Button
      variant="primary"
      size={isPage ? "lg" : "md"}
      className={isPage ? "w-full justify-center" : undefined}
      onClick={() => void save()}
      loading={isSaving}
      disabled={trimmed === ""}
    >
      {kind === "ask" ? "Ask" : "Save"}
    </Button>
  );
  const actions = isMessage
    ? withMessageActions({ assist, text: trimmed, isPage, saveButton })
    : saveButton;

  return (
    <div className="flex flex-col gap-4">
      <Field id={id} label={isMessage ? "Message from another app" : "Capture"}>
        <Textarea
          id={id}
          rows={isPage ? 8 : 4}
          maxLength={MAX_CAPTURE_LENGTH}
          value={text}
          placeholder="A thought, a task, a link…"
          className={isPage ? "text-md min-h-40! max-h-none!" : undefined}
          onChange={(event) => {
            setText(event.target.value);
            clearAssist();
          }}
          onKeyDown={({ key, metaKey, ctrlKey }) => {
            if (key === "Enter" && (metaKey || ctrlKey)) void save();
          }}
        />
      </Field>
      {isMessage ? <MessageAssistPanel state={assistState} /> : null}
      <div className="flex flex-wrap items-end gap-3">
        <SegmentedControl label="Type" options={KIND_OPTIONS} value={kind} onChange={setKind} />
        {kind === "ask" ? null : (
          <Field id={`${id}-project`} label="Project" optional>
            <Select
              id={`${id}-project`}
              value={project}
              options={[{ value: NO_PROJECT, label: "No project" }, ...projects]}
              onChange={setProject}
            />
          </Field>
        )}
      </div>
      {renderActions === undefined ? actions : renderActions(actions)}
    </div>
  );
}
