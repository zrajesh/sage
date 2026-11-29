"use client";
/** Quick capture, shortcut help, approvals and notifications overlays (design 03, section 5). */
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, Sheet } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/field";
import { EmptyState, Kbd } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { SHORTCUTS } from "./nav-config";

type OverlayProps = { open: boolean; onClose: () => void };

const CAPTURE_KEY = "sage-capture-queue";

/** Until capture is stored on the server (tasks 1.11, 4.5) a note is kept on this device only. */
function queueLocally(text: string): boolean {
  try {
    const raw = window.localStorage.getItem(CAPTURE_KEY);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    const queue: unknown[] = Array.isArray(parsed) ? (parsed as unknown[]) : []; // validated: array check
    const next = [...queue, { text, at: new Date().toISOString() }];
    window.localStorage.setItem(CAPTURE_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function QuickCapture({ open, onClose }: OverlayProps) {
  const [text, setText] = useState("");
  const id = useId();
  const toast = useToast();
  const save = () => {
    const trimmed = text.trim();
    if (trimmed === "") return;
    const saved = queueLocally(trimmed);
    toast({
      tone: saved ? "success" : "danger",
      title: saved ? "Saved on this device" : "Could not save",
    });
    if (saved) {
      setText("");
      onClose();
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Quick capture"
      description="Write it down now, sort it out later."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={text.trim() === ""}>
            Save
          </Button>
        </>
      }
    >
      <Field id={id} label="Note">
        <Textarea
          id={id}
          rows={4}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={({ key, metaKey, ctrlKey }) => {
            if (key === "Enter" && (metaKey || ctrlKey)) save();
          }}
        />
      </Field>
    </Dialog>
  );
}

export function ShortcutHelp({ open, onClose }: OverlayProps) {
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts">
      <dl className="flex flex-col gap-2">
        {SHORTCUTS.map(({ keys, action }) => (
          <div key={keys} className="flex items-center justify-between gap-4">
            <dt className="text-muted">{action}</dt>
            <dd>
              <Kbd>{keys}</Kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}

export function ApprovalsSheet({ open, onClose }: OverlayProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Approvals">
      <EmptyState
        title="Nothing waiting for you"
        description="Requests that need your approval will appear here."
      />
    </Sheet>
  );
}

export function NotificationsSheet({ open, onClose }: OverlayProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Notifications">
      <EmptyState title="You're all caught up" description="New notifications will appear here." />
    </Sheet>
  );
}
