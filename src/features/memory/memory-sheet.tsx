"use client";
/** Memory detail sheet (design 04, section 9): edit, mark expired, delete, and see every version. */
import { useEffect, useState } from "react";
import { MAX_MEMORY_LENGTH, type MemoryDetail, type MemoryHistory } from "@/contracts/memory";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/surface";
import { fetchHistory } from "./api";

const TRUST_LABELS: Record<MemoryDetail["trust"], string> = {
  owner_stated: "You said this",
  observed: "Seen in your records",
  inferred: "Sage inferred this",
  untrusted: "From outside content",
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function Versions({ history }: { history: MemoryHistory }) {
  const { versions } = history;
  return (
    <section aria-label="History" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">History</h3>
      <ol className="flex flex-col gap-2 border-l border-border pl-3">
        {versions.map(({ id, content, version, trust, createdAt, status }) => (
          <li key={id} className="text-sm">
            <p className="text-muted">
              Version {version} · {TRUST_LABELS[trust]} · {formatDate(createdAt)}
              {status === "active" ? " · current" : ` · ${status}`}
            </p>
            <p className="break-words">{content}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export type MemorySheetProps = {
  item: MemoryDetail | undefined;
  onClose: () => void;
  onSave: (input: { id: string; content: string }) => Promise<void>;
  onExpire: (id: string) => Promise<void>;
  onDelete: (item: MemoryDetail) => void;
};

type BodyProps = Omit<MemorySheetProps, "item" | "onClose"> & { item: MemoryDetail };

/** Remounted per memory (keyed by id), so the draft and history always belong to the open memory. */
function SheetBody({ item, onSave, onExpire, onDelete }: BodyProps) {
  const { id, content, memoryType, trust, sensitivity, validFrom, validUntil } = item;
  const [draft, setDraft] = useState(content);
  const [history, setHistory] = useState<MemoryHistory | undefined>(undefined);
  useEffect(() => {
    void fetchHistory(id).then(setHistory);
  }, [id]);
  const isChanged = draft.trim() !== "" && draft.trim() !== content;
  return (
    <div className="flex flex-col gap-4">
      <Field id="memory-edit" label="Memory">
        <Textarea
          id="memory-edit"
          rows={4}
          maxLength={MAX_MEMORY_LENGTH}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Badge>{memoryType}</Badge>
        <Badge>{TRUST_LABELS[trust]}</Badge>
        {sensitivity === "sensitive" ? <Badge tone="warning">Sensitive</Badge> : null}
      </div>
      {validFrom === null ? null : (
        <p className="text-sm text-muted">Valid from {formatDate(validFrom)}</p>
      )}
      {validUntil === null ? null : (
        <p className="text-sm text-muted">Valid until {formatDate(validUntil)}</p>
      )}
      {history === undefined ? (
        <Skeleton className="h-12 w-full" />
      ) : (
        <Versions history={history} />
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="destructive-ghost"
          onClick={() => {
            onDelete(item);
          }}
        >
          Delete
        </Button>
        <Button variant="secondary" onClick={() => void onExpire(id)}>
          Mark expired
        </Button>
        <Button
          variant="primary"
          disabled={!isChanged}
          onClick={() => void onSave({ id, content: draft.trim() })}
        >
          Save changes
        </Button>
      </div>
    </div>
  );
}

export function MemorySheet(props: MemorySheetProps) {
  const { item, onClose, ...actions } = props;
  return (
    <Sheet open={item !== undefined} onClose={onClose} title="Memory">
      {item === undefined ? null : <SheetBody key={item.id} item={item} {...actions} />}
    </Sheet>
  );
}
