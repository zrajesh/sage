"use client";
/**
 * Quick capture, shortcut help, approvals and notifications overlays (design 03, section 5), and the
 * "Sign in again" dialog.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, Sheet } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/surface";
import { CaptureForm } from "@/features/capture/capture-form";
import { ApprovalsList } from "@/features/approvals/approvals-list";
import { NotificationInbox } from "@/features/notifications/inbox";
import { reauthUrlFor } from "@/contracts/reauth";
import { REAUTH_EVENT } from "./api-fetch";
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

/**
 * Asks the owner to sign in again when a permission or key change needs a recent sign-in (security
 * 6; ADR-137). Opened by REAUTH_EVENT from apiFetch; signing in comes back to this screen when it is
 * an allowlisted return target.
 */
export function ReauthDialog() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => {
      setOpen(true);
    };
    window.addEventListener(REAUTH_EVENT, show);
    return () => {
      window.removeEventListener(REAUTH_EVENT, show);
    };
  }, []);
  const close = useCallback(() => {
    setOpen(false);
  }, []);
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Sign in again"
      description="For your security, this change needs a recent sign-in. Nothing was changed."
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              window.location.assign(reauthUrlFor(window.location.pathname));
            }}
          >
            Sign in again
          </Button>
        </>
      }
    />
  );
}
