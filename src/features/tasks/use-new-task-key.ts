"use client";
/**
 * The `C` shortcut for New task on task screens (design 04, section 6). Ignored while typing, with
 * modifier keys, and as the second key of "G then C", which goes to Chat.
 */
import { useEffect } from "react";

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const { tagName, isContentEditable } = target;
  return isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(tagName);
}

export function useNewTaskKey(onNewTask: () => void): void {
  useEffect(() => {
    let previousKey = "";
    function onKey(event: KeyboardEvent) {
      const { metaKey, ctrlKey, altKey, target } = event;
      const key = event.key.toLowerCase();
      const afterGo = previousKey === "g";
      previousKey = key;
      if (metaKey || ctrlKey || altKey || isTyping(target) || afterGo) return;
      // An open dialog or sheet owns the keyboard.
      if (document.querySelector("dialog[open]") !== null) return;
      if (key === "c") {
        event.preventDefault();
        onNewTask();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [onNewTask]);
}
