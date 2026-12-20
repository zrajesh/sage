"use client";
/**
 * Toasts (design 02, section 6). Responsibility: transient feedback with an optional action.
 * Public: ToastProvider, useToast, toastLifetimeMs. Max 3 stacked. Errors and toasts with an action
 * (Undo, Retry, View) stay until closed, so the action never runs out of time (WCAG 2.2.1, ADR-163);
 * the others last 5 s, paused while pointed at or focused. Error toasts are dropped while muted
 * (toast-mute.ts).
 * While a modal dialog or sheet is open the rest of the page is inert, so the toasts render inside
 * the topmost open one; otherwise their actions (Retry, Dismiss) could not be reached.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "./button";
import { areErrorToastsMuted } from "./toast-mute";

export type ToastInput = {
  title: string;
  description?: string;
  tone?: "neutral" | "success" | "danger";
  action?: { label: string; run: () => void };
};
type ToastItem = ToastInput & { id: number };

const MAX_VISIBLE = 3;
const AUTO_DISMISS_MS = 5000;
/** How long a toast stays on its own, or null when it stays until closed. */
export function toastLifetimeMs(toast: ToastInput): number | null {
  const { tone, action } = toast;
  if (tone === "danger" || action !== undefined) return null;
  return AUTO_DISMISS_MS;
}

const ToastContext = createContext<((toast: ToastInput) => void) | undefined>(undefined);

export function useToast() {
  const push = useContext(ToastContext);
  if (push === undefined) throw new Error("useToast needs a ToastProvider");
  return push;
}

/** The last opened modal dialog, or null when none is open. */
function topModal(): HTMLDialogElement | null {
  const open = [...document.querySelectorAll("dialog[open]")].filter(
    (dialog): dialog is HTMLDialogElement =>
      dialog instanceof HTMLDialogElement && dialog.matches(":modal"),
  );
  return open.at(-1) ?? null;
}

/** Where toasts render: inside the topmost modal dialog while one is open, else in place. */
function useToastHost(): HTMLDialogElement | null {
  const [host, setHost] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setHost(topModal());
    });
    observer.observe(document.body, { attributeFilter: ["open"], subtree: true, childList: true });
    return () => {
      observer.disconnect();
    };
  }, []);
  return host;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);
  const push = useCallback((toast: ToastInput) => {
    if (toast.tone === "danger" && areErrorToastsMuted()) return;
    const id = Date.now() + Math.random();
    setItems((current) => [...current, { ...toast, id }].slice(-MAX_VISIBLE));
  }, []);
  const value = useMemo(() => push, [push]);
  const host = useToastHost();
  const region = (
    <div
      role="region"
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-4 top-4 z-50 flex flex-col gap-2 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:top-auto sm:w-[360px]"
    >
      {items.map((item) => (
        <ToastCard key={item.id} item={item} onDismiss={dismiss} />
      ))}
    </div>
  );
  return (
    <ToastContext.Provider value={value}>
      {children}
      {host === null ? region : createPortal(region, host)}
    </ToastContext.Provider>
  );
}

/**
 * Dismisses after the toast's lifetime, counting only time it is not pointed at or focused.
 * Listens on the card itself (pointer and focus), so the card stays a plain status region.
 */
function useAutoDismiss(lifetimeMs: number | null, onExpire: () => void) {
  const card = useRef<HTMLDivElement>(null);
  const [isPaused, setPaused] = useState(false);
  const remainingMs = useRef(lifetimeMs);
  useEffect(() => {
    const element = card.current;
    if (element === null || lifetimeMs === null) return;
    const pause = () => {
      setPaused(true);
    };
    const resumeUnlessFocused = () => {
      setPaused(element.contains(document.activeElement) || element.matches(":hover"));
    };
    element.addEventListener("pointerenter", pause);
    element.addEventListener("focusin", pause);
    element.addEventListener("pointerleave", resumeUnlessFocused);
    element.addEventListener("focusout", resumeUnlessFocused);
    return () => {
      element.removeEventListener("pointerenter", pause);
      element.removeEventListener("focusin", pause);
      element.removeEventListener("pointerleave", resumeUnlessFocused);
      element.removeEventListener("focusout", resumeUnlessFocused);
    };
  }, [lifetimeMs]);
  useEffect(() => {
    const left = remainingMs.current;
    if (left === null || isPaused) return;
    const startedAt = Date.now();
    const timer = setTimeout(onExpire, left);
    return () => {
      clearTimeout(timer);
      remainingMs.current = Math.max(0, left - (Date.now() - startedAt));
    };
  }, [isPaused, onExpire]);
  return card;
}

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const { tone, title, description, action, id } = item;
  const isError = tone === "danger";
  const close = useCallback(() => {
    onDismiss(id);
  }, [onDismiss, id]);
  const card = useAutoDismiss(toastLifetimeMs(item), close);
  return (
    <div
      ref={card}
      role={isError ? "alert" : "status"}
      className={`pointer-events-auto flex items-start gap-3 rounded-md border bg-surface p-3 shadow-2 ${isError ? "border-danger" : "border-border"}`}
    >
      <div className="flex-1">
        <p className="font-medium">{title}</p>
        {description === undefined ? null : <p className="text-sm text-muted">{description}</p>}
      </div>
      {action === undefined ? null : (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            action.run();
            onDismiss(id);
          }}
        >
          {action.label}
        </Button>
      )}
      <Button
        size="icon"
        variant="ghost"
        aria-label="Dismiss"
        onClick={() => {
          onDismiss(id);
        }}
      >
        ×
      </Button>
    </div>
  );
}
