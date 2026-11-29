"use client";
/** Memory screen (design 04, section 9, basic): add, list and delete what Sage remembers. */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { MemoryItem } from "@/contracts/memory";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Banner, Card, EmptyState, Skeleton } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { AddMemoryForm } from "./add-memory-form";
import { createMemory, deleteMemory, fetchCandidates, fetchMemories } from "./api";

type Items = MemoryItem[] | undefined | "loading";

function MemoryRow({ item, onDelete }: { item: MemoryItem; onDelete: (item: MemoryItem) => void }) {
  const { content, memoryType, trust } = item;
  return (
    <li className="flex items-start justify-between gap-3 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="whitespace-pre-wrap break-words">{content}</p>
        <div className="mt-1 flex gap-2">
          <Badge>{memoryType}</Badge>
          <Badge tone={trust === "owner_stated" ? "success" : "neutral"}>
            {trust === "owner_stated" ? "You said this" : trust.replace("_", " ")}
          </Badge>
        </div>
      </div>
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

export function MemoryScreen() {
  const toast = useToast();
  const [items, setItems] = useState<Items>("loading");
  const [isBusy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [pending, setPending] = useState<MemoryItem | undefined>(undefined);

  const reload = useCallback(async () => {
    setItems(await fetchMemories());
  }, []);
  useEffect(() => {
    void fetchMemories().then(setItems);
    void fetchCandidates().then((list) => {
      setWaiting(list?.length ?? 0);
    });
  }, []);

  const add = async (input: Parameters<typeof createMemory>[0]) => {
    setBusy(true);
    const isAdded = await createMemory(input);
    setBusy(false);
    if (isAdded) await reload();
    else toast({ tone: "danger", title: "Could not save the memory" });
    return isAdded;
  };
  const remove = async () => {
    if (pending === undefined) return;
    const { id } = pending;
    setPending(undefined);
    if (await deleteMemory(id)) await reload();
    else toast({ tone: "danger", title: "Could not delete the memory" });
  };

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
      <h1 className="text-2xl font-semibold">Memory</h1>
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
      {items === "loading" ? (
        <Skeleton className="h-16 w-full" />
      ) : items === undefined ? (
        <p role="alert" className="text-danger">
          Could not load memories.
        </p>
      ) : items.length === 0 ? (
        <EmptyState title="No memories yet" description="Add something Sage should remember." />
      ) : (
        <ul aria-label="Memories">
          {items.map((item) => (
            <MemoryRow key={item.id} item={item} onDelete={setPending} />
          ))}
        </ul>
      )}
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
