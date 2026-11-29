"use client";
/**
 * Toasts (design 02, section 6). Responsibility: transient feedback with an optional action.
 * Public: ToastProvider, useToast. Max 3 stacked; errors stay until closed, others last 5 s.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Button } from "./button";

export type ToastInput = {
  title: string;
  description?: string;
  tone?: "neutral" | "success" | "danger";
  action?: { label: string; run: () => void };
};
type ToastItem = ToastInput & { id: number };

const MAX_VISIBLE = 3;
const AUTO_DISMISS_MS = 5000;
const ToastContext = createContext<((toast: ToastInput) => void) | undefined>(undefined);

export function useToast() {
  const push = useContext(ToastContext);
  if (push === undefined) throw new Error("useToast needs a ToastProvider");
  return push;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);
  const push = useCallback(
    (toast: ToastInput) => {
      const id = Date.now() + Math.random();
      setItems((current) => [...current, { ...toast, id }].slice(-MAX_VISIBLE));
      if (toast.tone !== "danger")
        setTimeout(() => {
          dismiss(id);
        }, AUTO_DISMISS_MS);
    },
    [dismiss],
  );
  const value = useMemo(() => push, [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="region"
        aria-label="Notifications"
        className="pointer-events-none fixed inset-x-4 top-4 z-50 flex flex-col gap-2 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:top-auto sm:w-[360px]"
      >
        {items.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const { tone, title, description, action, id } = item;
  const isError = tone === "danger";
  return (
    <div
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
