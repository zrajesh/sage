"use client";
/**
 * Shell overlays for screens. Responsibility: let a screen open a shell overlay (for example Home's
 * "View all" opens the approvals sheet) and see which one is open, so it can refresh what the
 * overlay may have changed once it closes. Public: OverlayProvider, useOverlays, type OverlayName.
 */
import { createContext, useContext, type ReactNode } from "react";

export type OverlayName =
  | "palette"
  | "capture"
  | "help"
  | "approvals"
  | "notifications"
  | "more"
  | "research"
  | "engineering";

type Overlays = { open: OverlayName | undefined; show: (name: OverlayName) => () => void };

const OverlayContext = createContext<Overlays | undefined>(undefined);

export function OverlayProvider({ value, children }: { value: Overlays; children: ReactNode }) {
  return <OverlayContext.Provider value={value}>{children}</OverlayContext.Provider>;
}

/** The shell's overlays; outside the shell nothing is open and `show` does nothing. */
export function useOverlays(): Overlays {
  return useContext(OverlayContext) ?? { open: undefined, show: () => () => undefined };
}
