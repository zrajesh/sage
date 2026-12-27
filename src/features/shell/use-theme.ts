"use client";
/** Theme preference: system by default, explicit light or dark kept in this browser only. */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { THEME_KEY as KEY } from "./theme-script";

export type ThemeChoice = "system" | "light" | "dark";
const CHANGED = "sage-theme-changed";
const ORDER: readonly ThemeChoice[] = ["system", "light", "dark"];

function readStored(): ThemeChoice {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
  };
}

function apply(choice: ThemeChoice): void {
  const { dataset } = document.documentElement;
  if (choice === "system") delete dataset.theme;
  else dataset.theme = choice;
}

function store(choice: ThemeChoice): void {
  try {
    if (choice === "system") window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, choice);
  } catch {
    // Storage can be blocked; the theme still applies for this visit.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** The theme control's name, which says the current choice (shell footer, More sheet, menu). */
export const THEME_LABEL: Readonly<Record<ThemeChoice, string>> = {
  system: "Theme: system",
  light: "Theme: light",
  dark: "Theme: dark",
};

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, readStored, () => "system" as const);
  useEffect(() => {
    apply(theme);
  }, [theme]);
  const cycle = useCallback(() => {
    store(ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length] ?? "system");
  }, [theme]);
  return { theme, cycle };
}
