"use client";
/**
 * Error fallback (design 04, section 23) for a screen that fails while rendering in the browser.
 * It shows the reference the server logged (the error's digest), never the error's own message,
 * which can hold private details. "Try again" asks the framework to load and render the failed
 * part again; "Go home" is a plain anchor so the fallback works even when the router does not.
 */
import { useEffect, useRef } from "react";

export function referenceOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("digest" in error)) return undefined;
  const { digest } = error;
  return typeof digest === "string" && digest !== "" ? digest : undefined;
}

export function ErrorFallback(props: { error: unknown; retry: () => void }) {
  const { error, retry } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  const reference = referenceOf(error);
  // The fallback replaces what the owner was looking at, so their place moves to its heading.
  useEffect(() => {
    heading.current?.focus();
  }, [error]);
  return (
    <div role="alert" className="mx-auto flex w-full max-w-[400px] flex-col gap-6 py-12">
      <div className="flex flex-col gap-2">
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-3xl font-semibold text-text focus:outline-none!"
        >
          Something went wrong on our side.
        </h1>
        <p className="text-muted">Try again in a moment. Nothing you saved is lost.</p>
        {reference === undefined ? null : (
          <p className="text-sm text-muted">
            Reference <code className="select-all break-all font-mono text-text">{reference}</code>
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={retry}
          className="inline-flex h-10 items-center rounded-md bg-accent px-4 font-medium text-accent-fg hover:bg-accent-hover focus-ring coarse:min-h-tap"
        >
          Try again
        </button>
        {/* A plain anchor: the framework link would add to every route's first load. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/"
          className="inline-flex h-10 items-center rounded-md border border-border-strong bg-surface px-4 font-medium text-text hover:bg-surface-2 focus-ring coarse:min-h-tap"
        >
          Go home
        </a>
      </div>
    </div>
  );
}
