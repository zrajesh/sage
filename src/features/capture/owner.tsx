"use client";
/**
 * The signed-in owner for captures kept on this device: captures are stored and sent per owner
 * (queue.ts). Provided once by the app shell from the server session. Public: CaptureOwnerProvider,
 * useCaptureOwner.
 */
import { createContext, useContext, type ReactNode } from "react";

const CaptureOwner = createContext<string | undefined>(undefined);

export function CaptureOwnerProvider({
  ownerId,
  children,
}: {
  ownerId: string;
  children: ReactNode;
}) {
  return <CaptureOwner.Provider value={ownerId}>{children}</CaptureOwner.Provider>;
}

/** The owner id; throws outside the signed-in shell, where nothing may be captured. */
export function useCaptureOwner(): string {
  const ownerId = useContext(CaptureOwner);
  if (ownerId === undefined) {
    throw new Error("useCaptureOwner needs CaptureOwnerProvider");
  }
  return ownerId;
}
