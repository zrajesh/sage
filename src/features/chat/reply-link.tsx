"use client";
/**
 * A web link in a reply. Responsibility: never let a click quietly carry data out. A reply can be
 * shaped by untrusted passages, which may plant a link whose address holds private text (in the
 * path or query). The link shows its real host next to its label, and opening it first shows the
 * full address with Open and Cancel. Public: ReplyLink, hostOf.
 */
import { useState } from "react";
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

export function ReplyLink({ text, href }: { text: string; href: string }) {
  const [isConfirming, setConfirming] = useState(false);
  const host = hostOf(href);
  const close = () => {
    setConfirming(false);
  };
  return (
    <>
      <a
        className="text-accent underline"
        href={href}
        rel="noreferrer noopener"
        target="_blank"
        onClick={(event) => {
          event.preventDefault();
          setConfirming(true);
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
            <Dialog
              open
              onClose={close}
              title="Open this link?"
              description="It leaves Sage. Check the full address before you open it."
              footer={
                <>
                  <Button onClick={close}>Cancel</Button>
                  <Button
                    variant="primary"
                    onClick={() => {
                      close();
                      window.open(href, "_blank", "noopener,noreferrer");
                    }}
                  >
                    Open link
                  </Button>
                </>
              }
            >
              <p className="mt-3 break-all rounded-md bg-surface-2 p-2 font-mono text-sm">{href}</p>
            </Dialog>,
            document.body,
          )
        : null}
    </>
  );
}
