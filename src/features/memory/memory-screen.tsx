"use client";
/** Memory explorer (design 04, section 9): filter, open, correct, expire and delete what Sage remembers. */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { MEMORY_TYPE_VALUES, type MemoryDetail } from "@/contracts/memory";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/controls";
import { ConfirmDialog } from "@/components/ui/dialog";
import { TextInput } from "@/components/ui/field";
import { Banner, Card, EmptyState } from "@/components/ui/surface";
import { LoadView, RefreshIndicator } from "@/features/shell/load-view";
import { useInitialLoad } from "@/features/shell/use-load";
import { useToast } from "@/components/ui/toast";
import { AddMemoryForm } from "./add-memory-form";
import {
  createMemory,
  deleteMemory,
  editMemory,
  expireMemory,
  fetchCandidates,
  fetchMemories,
} from "./api";
import {
  activeFilterCount,
  MemoryFilterBar,
  NO_FILTERS,
  type MemoryFilters,
} from "./memory-filters";
import { TRUST_LABELS } from "./trust-labels";
import { MemorySheet } from "./memory-sheet";

type TypeTab = "all" | (typeof MEMORY_TYPE_VALUES)[number];

const TABS: { value: TypeTab; label: string }[] = [
  { value: "all", label: "All" },
  ...MEMORY_TYPE_VALUES.map((value) => ({
    value,
    label: value.charAt(0).toUpperCase() + value.slice(1),
  })),
];

function MemoryRow(props: {
  item: MemoryDetail;
  onOpen: (item: MemoryDetail) => void;
  onDelete: (item: MemoryDetail) => void;
}) {
  const { item, onOpen, onDelete } = props;
  const { content, memoryType, trust } = item;
  return (
    <li className="flex items-start justify-between gap-3 border-b border-border py-3 last:border-b-0">
      <button
        type="button"
        onClick={() => {
          onOpen(item);
        }}
        className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-ring coarse:min-h-tap"
      >
        <span className="block whitespace-pre-wrap break-words">{content}</span>
        <span className="mt-1 flex gap-2">
          <Badge>{memoryType}</Badge>
          <Badge tone={trust === "owner_stated" ? "success" : "neutral"}>
            {TRUST_LABELS[trust]}
          </Badge>
        </span>
      </button>
      <Button
        size="sm"
        variant="destructive-ghost"
        aria-label={`Delete memory: ${content.slice(0, 40)}`}
        onClick={() => {
          onDelete(item);
        }}
      >
        Delete
      </Button>
    </li>
  );
}

function MemoryList(props: {
  items: readonly MemoryDetail[];
  isFiltered: boolean;
  onClear: () => void;
  onOpen: (item: MemoryDetail) => void;
  onDelete: (item: MemoryDetail) => void;
}) {
  const { items, isFiltered, onClear, onOpen, onDelete } = props;
  if (items.length === 0) {
    return (
      <EmptyState
        title={isFiltered ? "No memories match these filters" : "No memories yet"}
        description={
          isFiltered
            ? "Try a different type, source, status or search."
            : "Add something Sage should remember."
        }
        action={
          isFiltered ? (
            <Button variant="ghost" size="sm" onClick={onClear}>
              Clear filters
            </Button>
          ) : undefined
        }
      />
    );
  }
  return (
    <ul aria-label="Memories">
      {items.map((item) => (
        <MemoryRow key={item.id} item={item} onOpen={onOpen} onDelete={onDelete} />
      ))}
    </ul>
  );
}

/**
 * What the page loaded on the server (ADR-146): the active memories (the first view without
 * filters) and how many suggestions wait for review, when those reads worked.
 */
export type MemoryInitial = { memories: MemoryDetail[] | undefined; waiting: number | undefined };

function useExplorer(initial: MemoryInitial) {
  const { memories, waiting: initialWaiting } = initial;
  const [tab, setTab] = useState<TypeTab>("all");
  const [text, setText] = useState("");
  const [filters, setFilters] = useState<MemoryFilters>(NO_FILTERS);
  const [waiting, setWaiting] = useState(initialWaiting ?? 0);
  const load = useCallback(
    () => fetchMemories({ type: tab === "all" ? "" : tab, q: text.trim(), ...filters }),
    [tab, text, filters],
  );
  // Debounced so typing a search does not send a request per key.
  const { view, reload } = useInitialLoad(load, memories, { delayMs: 200 });
  useEffect(() => {
    if (initialWaiting !== undefined) return;
    void fetchCandidates().then((result) => {
      if (result.kind !== "loaded") return;
      const { value } = result;
      setWaiting(value.length);
    });
  }, [initialWaiting]);
  const isFiltered = text !== "" || tab !== "all" || activeFilterCount(filters) > 0;
  const clear = () => {
    setTab("all");
    setText("");
    setFilters(NO_FILTERS);
  };
  const filtering = { filters, setFilters, isFiltered, clear };
  return { tab, setTab, text, setText, view, waiting, reload, filtering };
}

function useActions(reload: () => Promise<void>) {
  const toast = useToast();
  const [isBusy, setBusy] = useState(false);
  const [open, setOpen] = useState<MemoryDetail | undefined>(undefined);
  const [pending, setPending] = useState<MemoryDetail | undefined>(undefined);
  const run = async (work: () => Promise<boolean>, failure: string) => {
    if (await work()) {
      setOpen(undefined);
      await reload();
    } else toast({ tone: "danger", title: failure });
  };
  return {
    isBusy,
    open,
    setOpen,
    pending,
    setPending,
    add: async (input: Parameters<typeof createMemory>[0]) => {
      setBusy(true);
      const outcome = await createMemory(input);
      setBusy(false);
      if (outcome === "failed") {
        toast({ tone: "danger", title: "Could not save the memory" });
        return false;
      }
      if (outcome === "duplicate") toast({ title: "You already have this memory" });
      await reload();
      return true;
    },
    save: async (input: { id: string; content: string }) => {
      await run(() => editMemory(input), "Could not save the change");
    },
    expire: async (id: string) => {
      await run(() => expireMemory(id), "Could not mark the memory expired");
    },
    remove: async () => {
      if (pending === undefined) return;
      const { id } = pending;
      setPending(undefined);
      await run(() => deleteMemory(id), "Could not delete the memory");
    },
  };
}

export function MemoryScreen({ initial }: { initial: MemoryInitial }) {
  const { tab, setTab, text, setText, view, waiting, reload, filtering } = useExplorer(initial);
  const { filters, setFilters, isFiltered, clear } = filtering;
  const actions = useActions(reload);
  const { isBusy, open, setOpen, pending, setPending, add, save, expire, remove } = actions;
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold">Memory</h1>
        <RefreshIndicator view={view} />
      </div>
      {waiting > 0 ? (
        <Banner>
          {waiting} {waiting === 1 ? "memory needs" : "memories need"} review.{" "}
          <Link href="/memory/review" className="font-medium underline">
            Review
          </Link>
        </Banner>
      ) : null}
      <Card title="What Sage remembers" description="Sage uses these facts in every chat.">
        <AddMemoryForm isBusy={isBusy} onAdd={add} />
      </Card>
      <Tabs label="Memory type" options={TABS} value={tab} onChange={setTab} />
      <TextInput
        id="memory-search"
        type="search"
        aria-label="Search memories"
        placeholder="Search memories"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      <MemoryFilterBar value={filters} onChange={setFilters} />
      <LoadView view={view} what="memories" onRetry={() => void reload()}>
        {(items) => (
          <MemoryList
            items={items}
            isFiltered={isFiltered}
            onClear={clear}
            onOpen={setOpen}
            onDelete={setPending}
          />
        )}
      </LoadView>
      <MemorySheet
        item={open}
        onClose={() => {
          setOpen(undefined);
        }}
        onSave={save}
        onExpire={expire}
        onDelete={setPending}
      />
      <ConfirmDialog
        open={pending !== undefined}
        title="Delete this memory?"
        description="Sage will no longer use it."
        confirmLabel="Delete memory"
        onClose={() => {
          setPending(undefined);
        }}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
