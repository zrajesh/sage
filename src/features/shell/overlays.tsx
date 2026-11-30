"use client";
/** Quick capture, shortcut help, approvals and notifications overlays (design 03, section 5). */
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog, Sheet } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/surface";
import { CaptureForm } from "@/features/capture/capture-form";
import { ApprovalsList } from "@/features/approvals/approvals-list";
import { NotificationInbox } from "@/features/notifications/inbox";
import { SHORTCUTS } from "./nav-config";

type OverlayProps = { open: boolean; onClose: () => void };

export function QuickCapture({ open, onClose }: OverlayProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Quick capture"
      description="Write it down now, sort it out later."
    >
      {open ? (
        <CaptureForm
          layout="dialog"
          onDone={onClose}
          renderActions={(save) => (
            <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button onClick={onClose}>Cancel</Button>
              {save}
            </div>
          )}
        />
      ) : null}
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
      {open ? <ApprovalsList /> : null}
    </Sheet>
  );
}

export function NotificationsSheet({ open, onClose }: OverlayProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Notifications">
      {open ? <NotificationInbox onNavigate={onClose} /> : null}
      <Link
        href="/notifications"
        onClick={onClose}
        className="mt-4 inline-block text-sm text-accent underline-offset-2 hover:underline"
      >
        Open inbox and rules
      </Link>
    </Sheet>
  );
}
