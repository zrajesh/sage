"use client";
/**
 * Settings > Browser actions (ADV-3, ADR-087): the sites Sage may open and fill in forms on during
 * background work. Adding or removing a site saves at once; the server's reason is shown under the
 * field when it refuses an entry. Focus moves to the next site after a removal. Public:
 * BrowserSitesCard.
 */
import { useCallback, useMemo, useState, type SyntheticEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { Card } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { MAX_BROWSER_SITES } from "@/contracts/browser";
import { LoadView } from "@/features/shell/load-view";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import {
  REMOVAL_FALLBACK,
  useFocusAfterRemoval,
} from "@/features/suggestions/use-focus-after-removal";
import { fetchBrowserSites, saveBrowserSites } from "./browser-api";

const FOCUS_RING =
  "rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const FIELD_ID = "browser-site";

function SiteRow(props: { host: string; onRemove: (host: string) => Promise<void> }) {
  const { host, onRemove } = props;
  const [isBusy, setIsBusy] = useState(false);
  return (
    <li
      tabIndex={-1}
      className={`flex min-w-0 items-center justify-between gap-2 border-b border-border py-2 first:pt-0 last:border-b-0 last:pb-0 ${FOCUS_RING}`}
    >
      <span className="min-w-0 font-mono text-sm break-all">{host}</span>
      <Button
        size="sm"
        variant="ghost"
        loading={isBusy}
        aria-label={`Remove ${host}`}
        onClick={() => {
          setIsBusy(true);
          void onRemove(host).finally(() => {
            setIsBusy(false);
          });
        }}
      >
        Remove
      </Button>
    </li>
  );
}

function AddSiteForm(props: {
  isFull: boolean;
  onAdd: (entry: string) => Promise<string | undefined>;
}) {
  const { isFull, onAdd } = props;
  const [entry, setEntry] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [isBusy, setIsBusy] = useState(false);
  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    const trimmed = entry.trim();
    if (trimmed === "") {
      setError("Enter a website name, such as docs.example.org.");
      return;
    }
    setIsBusy(true);
    const problem = await onAdd(trimmed);
    setIsBusy(false);
    setError(problem);
    if (problem === undefined) setEntry("");
  };
  const help = isFull
    ? `You have allowed ${MAX_BROWSER_SITES} sites, the most there can be. Remove one to add another.`
    : "A website name such as docs.example.org. Each subdomain needs its own entry.";
  return (
    <form
      noValidate
      className="flex flex-col gap-2 sm:flex-row sm:items-start"
      onSubmit={(event) => void submit(event)}
    >
      <div className="min-w-0 flex-1">
        <Field
          id={FIELD_ID}
          label="Add a site"
          help={help}
          {...(error === undefined ? {} : { error })}
        >
          <TextInput
            id={FIELD_ID}
            value={entry}
            invalid={error !== undefined}
            disabled={isFull}
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
            onChange={(event) => {
              setEntry(event.target.value);
            }}
          />
        </Field>
      </div>
      <Button
        type="submit"
        variant="secondary"
        loading={isBusy}
        disabled={isFull}
        className="sm:mt-6"
      >
        Add site
      </Button>
    </form>
  );
}

export function BrowserSitesCard() {
  const load = useCallback(() => fetchBrowserSites(), []);
  const { view, reload, update } = useLoad(load);
  const toast = useToast();
  const hosts = loadedValue(view)?.allowedHosts;
  const items = useMemo(() => hosts?.map((host) => ({ id: host })), [hosts]);
  const { containerRef, track } = useFocusAfterRemoval(items);

  const save = async (next: string[]): Promise<string | undefined> => {
    const result = await saveBrowserSites(next);
    if (result.kind === "saved") {
      const { allowedHosts } = result;
      update(() => ({ allowedHosts }));
      toast({ tone: "success", title: "Saved" });
      return undefined;
    }
    if (result.kind === "refused") {
      const { message } = result;
      return message;
    }
    toast({ tone: "danger", title: "Could not save. Showing the latest." });
    await reload();
    return undefined;
  };
  const remove = async (host: string) => {
    track(host);
    await save((hosts ?? []).filter((candidate) => candidate !== host));
  };

  return (
    <Card
      title="Browser actions"
      description="Sites Sage may open during background work. It opens nothing else, and it asks you before submitting any form."
    >
      <div className="flex flex-col gap-4">
        <div ref={containerRef} className="contents">
          <LoadView view={view} what="allowed sites" onRetry={() => void reload()}>
            {({ allowedHosts }) =>
              allowedHosts.length === 0 ? (
                <p
                  tabIndex={-1}
                  {...REMOVAL_FALLBACK}
                  className={`text-sm text-muted ${FOCUS_RING}`}
                >
                  No sites yet, so Sage opens no web pages during background work.
                </p>
              ) : (
                <ul data-removal-list aria-label="Allowed sites" className="flex flex-col">
                  {allowedHosts.map((host) => (
                    <SiteRow key={host} host={host} onRemove={remove} />
                  ))}
                </ul>
              )
            }
          </LoadView>
        </div>
        {hosts === undefined ? null : (
          <AddSiteForm
            isFull={hosts.length >= MAX_BROWSER_SITES}
            onAdd={(entry) => save([...hosts, entry])}
          />
        )}
      </div>
    </Card>
  );
}
