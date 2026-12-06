"use client";
/**
 * Shell overlays for screens. Responsibility: let a screen open a shell overlay (for example Home's
 * "View all" opens the approvals sheet) and see which one is open, so it can refresh what the
 * overlay may have changed once it closes; a repository row opens "Ask about code" on itself.
 * Public: OverlayProvider, useOverlays, type OverlayName, type Overlays.
 */
import { createContext, useContext, type ReactNode } from "react";

export type OverlayName =
  | "palette"
  | "shopping"
  | "capture"
  | "help"
  | "approvals"
  | "notifications"
  | "more"
  | "research"
  /** The research dialog with weekly monitoring chosen (the "Watch a topic" template). */
  | "watch-topic"
  | "engineering";

export type Overlays = {
  open: OverlayName | undefined;
  show: (name: OverlayName) => () => void;
  /** Opens "Ask about code" with this repository chosen. */
  askAboutCode: (repository: string) => () => void;
};

const OverlayContext = createContext<Overlays | undefined>(undefined);

export function OverlayProvider({ value, children }: { value: Overlays; children: ReactNode }) {
  return <OverlayContext.Provider value={value}>{children}</OverlayContext.Provider>;
}

/** The shell's overlays; outside the shell nothing is open and `show` does nothing. */
export function useOverlays(): Overlays {
  const none = () => () => undefined;
  return useContext(OverlayContext) ?? { open: undefined, show: none, askAboutCode: none };
}
