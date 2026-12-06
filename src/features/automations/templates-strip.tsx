"use client";
/**
 * Templates strip on Automations (design 04 section 14): shown while the owner has few
 * automations. Each template opens the editor with its form filled in; "Watch a topic" opens the
 * research dialog with weekly monitoring already chosen. Public: TemplatesStrip.
 */
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useOverlays } from "@/features/shell/overlay-context";
import { TEMPLATES } from "./templates";

/** The `secondary sm` button look, for the templates that navigate. */
const SECONDARY_SM =
  "inline-flex h-7 items-center rounded-md border border-border-strong bg-surface px-2.5 text-sm font-medium text-text hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-[44px]";

export function TemplatesStrip() {
  const { show } = useOverlays();
  return (
    <section aria-labelledby="automation-templates" className="flex flex-col gap-3">
      <h2 id="automation-templates" className="text-base font-semibold">
        Templates
      </h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {TEMPLATES.map(({ id, label, description }) => (
          <li
            key={id}
            className="flex flex-col items-start gap-2 rounded-md border border-border bg-surface p-4"
          >
            <h3 className="text-sm font-semibold">{label}</h3>
            <p className="flex-1 text-sm text-muted">{description}</p>
            {id === "watch-topic" ? (
              <Button size="sm" aria-label={`Use template ${label}`} onClick={show("watch-topic")}>
                Use template
              </Button>
            ) : (
              <Link
                href={`/automations/new?template=${id}`}
                aria-label={`Use template ${label}`}
                className={SECONDARY_SM}
              >
                Use template
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
