"use client";
/** Global keyboard shortcuts (design 03, section 6). Never fires while typing, except ⌘ combos. */
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { GO_KEYS } from "./nav-config";

export type ShortcutActions = {
  palette: () => void;
  capture: () => void;
  help: () => void;
  collapse: () => void;
};

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const { tagName, isContentEditable } = target;
  return isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(tagName);
}

export function useShortcuts(actions: ShortcutActions): void {
  const router = useRouter();
  const goPending = useRef(false);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const { metaKey, ctrlKey, altKey, shiftKey, target } = event;
      const key = event.key.toLowerCase();
      if (metaKey || ctrlKey) {
        const run = comboAction({
          key,
          shiftKey,
          actions,
          newChat: () => {
            router.push("/chat");
          },
        });
        if (run) event.preventDefault();
        return;
      }
      if (isTyping(target) || altKey) return;
      if (goPending.current) {
        goPending.current = false;
        const destination = GO_KEYS[key];
        if (destination !== undefined) router.push(destination);
        return;
      }
      if (key === "g") goPending.current = true;
      if (event.key === "?") actions.help();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [actions, router]);
}

type Combo = { key: string; shiftKey: boolean; actions: ShortcutActions; newChat: () => void };

function comboAction({ key, shiftKey, actions, newChat }: Combo): boolean {
  const { palette, capture, collapse } = actions;
  if (key === "k") {
    if (shiftKey) capture();
    else palette();
    return true;
  }
  if (key === "\\") {
    collapse();
    return true;
  }
  if (key === "n" && !shiftKey) {
    newChat();
    return true;
  }
  return false;
}
