"use client";
/** Rename from the chat list row menu (design 04 section 4). Public: RenameChatDialog. */
import { useEffect, useState, type SyntheticEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, TextInput } from "@/components/ui/field";

type Props = {
  title: string;
  onClose: () => void;
  /** Resolves when the new title was saved or refused; the dialog stays busy until then. */
  onRename: (title: string) => Promise<void>;
};

/** Rendered only while open, so the draft starts from the current title. */
export function RenameChatDialog({ title, onClose, onRename }: Props) {
  const [draft, setDraft] = useState(title);
  const [isSaving, setSaving] = useState(false);
  useEffect(() => {
    document.getElementById("rename-chat")?.focus();
  }, []);
  const next = draft.trim();
  const isUnchanged = next === "" || next === title;
  const save = async (event?: SyntheticEvent) => {
    event?.preventDefault();
    if (isUnchanged) return;
    setSaving(true);
    await onRename(next);
    setSaving(false);
    onClose();
  };
  return (
    <Dialog
      open
      title="Rename chat"
      onClose={onClose}
      isDismissible={!isSaving}
      footer={
        <>
          <Button onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={isSaving}
            disabled={isUnchanged}
            onClick={() => void save()}
          >
            Save
          </Button>
        </>
      }
    >
      <form onSubmit={(event) => void save(event)}>
        <Field id="rename-chat" label="Title">
          <TextInput
            id="rename-chat"
            className="w-full"
            maxLength={120}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        </Field>
      </form>
    </Dialog>
  );
}
