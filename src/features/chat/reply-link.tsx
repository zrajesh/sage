"use client";
/**
 * A web link in a reply. Responsibility: never let a click quietly carry data out. A reply can be
 * shaped by untrusted passages, which may plant a link whose address holds private text (in the
 * path or query). The link shows its real host next to its label, and opening it first shows the
 * full address with Open and Cancel. The confirmation lives in LinkConfirmProvider, above the
 * messages, so it stays open while the reply re-renders (a finished reply renders again once its
 * sources are checked). Public: ReplyLink, LinkConfirmProvider, hostOf.
 */
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

/** The host the link really goes to; the address is already limited to http(s) by the parser. */
export function hostOf(href: string): string {
  try {
    return new URL(href).host;
  } catch {
    return href;
  }
}

function LinkConfirmDialog({ href, onClose }: { href: string; onClose: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      title="Open this link?"
      description="It leaves Sage. Check the full address before you open it."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              window.open(href, "_blank", "noopener,noreferrer");
            }}
          >
            Open link
          </Button>
        </>
      }
    >
      <p className="mt-3 break-all rounded-md bg-surface-2 p-2 font-mono text-sm">{href}</p>
    </Dialog>
  );
}

const ConfirmLink = createContext<((href: string) => void) | null>(null);

/** Holds the one open link confirmation for everything rendered inside it. */
export function LinkConfirmProvider({ children }: { children: ReactNode }) {
  const [href, setHref] = useState<string | null>(null);
  return (
    <ConfirmLink.Provider value={setHref}>
      {children}
      {href === null ? null : (
        <LinkConfirmDialog
          href={href}
          onClose={() => {
            setHref(null);
          }}
        />
      )}
    </ConfirmLink.Provider>
  );
}

export function ReplyLink({ text, href }: { text: string; href: string }) {
  const confirmAbove = useContext(ConfirmLink);
  // Without a provider the link confirms on its own (it then closes if the link re-mounts).
  const [isConfirming, setConfirming] = useState(false);
  const host = hostOf(href);
  return (
    <>
      <a
        className="text-accent underline"
        href={href}
        rel="noreferrer noopener"
        target="_blank"
        onClick={(event) => {
          event.preventDefault();
          if (confirmAbove === null) setConfirming(true);
          else confirmAbove(href);
        }}
      >
        {text}
      </a>
      {text === href || text === host ? null : (
        <span className="text-sm text-muted"> ({host})</span>
      )}
      {/* A dialog cannot sit inside the reply's paragraph; it only exists in the browser, on click. */}
      {isConfirming
        ? createPortal(
            <LinkConfirmDialog
              href={href}
              onClose={() => {
                setConfirming(false);
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}
