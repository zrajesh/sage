"use client";
/**
 * Overlays (design 02, section 6). Responsibility: Dialog, ConfirmDialog and Sheet on the native
 * <dialog> element, which traps focus, closes on Escape and returns focus for free.
 * Public: Dialog, ConfirmDialog, Sheet. Sheet is a right panel on desktop and a bottom sheet on mobile.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./button";

type OverlayProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  /** False while work inside must finish: Escape and the backdrop do not close it. */
  isDismissible?: boolean;
};

/** Focus goes back to `opener` when it is still on the page and focus was left inside or nowhere. */
function returnFocus(opener: HTMLElement | null, dialog: HTMLDialogElement) {
  const { activeElement } = document;
  const isLost =
    activeElement === null || activeElement === document.body || dialog.contains(activeElement);
  if (opener?.isConnected === true && isLost) opener.focus();
}

function useNativeDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    if (open && !el.open) {
      const { activeElement } = document;
      opener.current = activeElement instanceof HTMLElement ? activeElement : null;
      el.showModal();
    }
    if (!open && el.open) el.close();
  }, [open]);
  useEffect(() => {
    const el = ref.current;
    // A dialog removed while open is never closed, so the browser does not return focus (F8).
    return () => {
      if (el?.open === true) returnFocus(opener.current, el);
    };
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    el.addEventListener("close", onClose);
    return () => {
      el.removeEventListener("close", onClose);
    };
  }, [onClose]);
  return ref;
}

function closeOnBackdrop(event: React.MouseEvent<HTMLDialogElement>) {
  const { target, currentTarget } = event;
  if (target === currentTarget) currentTarget.close();
}

function Body({ title, description, children, footer }: Omit<OverlayProps, "open" | "onClose">) {
  return (
    <div className="flex flex-col gap-3 p-5">
      <header>
        <h2 className="text-lg font-semibold">{title}</h2>
        {description === undefined ? null : <p className="text-muted">{description}</p>}
      </header>
      {children}
      {footer === undefined ? null : (
        <footer className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {footer}
        </footer>
      )}
    </div>
  );
}

const DIALOG_BOX =
  "m-auto w-[min(480px,calc(100vw-32px))] rounded-lg border border-border bg-surface text-text shadow-3 backdrop:bg-overlay";
/** Below 640 px a long form takes the whole screen (design 06); wider screens keep the dialog. */
const FULL_ON_PHONE =
  "max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-screen max-sm:max-w-none max-sm:rounded-none max-sm:border-0";

export function Dialog(props: OverlayProps & { isFullScreenOnPhone?: boolean }) {
  const { open, onClose, isDismissible = true, isFullScreenOnPhone = false, ...bodyProps } = props;
  const ref = useNativeDialog(open, onClose);
  useEffect(() => {
    const el = ref.current;
    if (el === null || isDismissible) return;
    const keepOpen = (event: Event) => {
      event.preventDefault();
    };
    el.addEventListener("cancel", keepOpen);
    return () => {
      el.removeEventListener("cancel", keepOpen);
    };
  }, [ref, isDismissible]);
  return (
    // The backdrop click is a pointer convenience; Escape and the buttons are the keyboard path.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-label={props.title}
      onClick={isDismissible ? closeOnBackdrop : undefined}
      className={isFullScreenOnPhone ? `${DIALOG_BOX} ${FULL_ON_PHONE}` : DIALOG_BOX}
    >
      <Body {...bodyProps} />
    </dialog>
  );
}

type ConfirmProps = Omit<OverlayProps, "footer" | "children" | "isDismissible"> & {
  confirmLabel: string;
  onConfirm: () => void;
  destructive?: boolean;
  /** True while the confirmed action runs: the confirm button shows progress, nothing closes it. */
  pending?: boolean;
};

/** Cancel is focused by default; the confirm label names the outcome ("Delete project"). */
export function ConfirmDialog({
  confirmLabel,
  onConfirm,
  destructive = true,
  pending = false,
  ...rest
}: ConfirmProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const { open, onClose } = rest;
  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);
  return (
    <Dialog
      {...rest}
      isDismissible={!pending}
      footer={
        <>
          <Button ref={cancelRef} onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant={destructive ? "destructive" : "primary"}
            onClick={onConfirm}
            loading={pending}
          >
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}

export function Sheet(props: OverlayProps) {
  const { open, onClose, ...bodyProps } = props;
  const ref = useNativeDialog(open, onClose);
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-label={props.title}
      onClick={closeOnBackdrop}
      className={
        "m-0 max-h-[85dvh] w-full max-w-none self-end rounded-t-lg border border-border bg-surface text-text shadow-3 backdrop:bg-overlay " +
        "sm:ml-auto sm:h-dvh sm:max-h-none sm:w-[400px] sm:self-auto sm:rounded-none sm:rounded-l-lg"
      }
    >
      <span
        aria-hidden="true"
        className="mx-auto mt-2 block h-1 w-10 rounded-full bg-border-strong sm:hidden"
      />
      <Body {...bodyProps} />
    </dialog>
  );
}
