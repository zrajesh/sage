"use client";
/**
 * Upload and Add URL dialogs (design 04, section 11): a drop zone with per-file progress rows, and
 * a single address field. Each file reports its own outcome: added, already there, unsupported or
 * failed with the reason.
 */
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, TextInput } from "@/components/ui/field";
import { addUrl, uploadDocument, type IngestOutcome } from "./api";

const MAX_FILES = 10;
const ACCEPT = ".pdf,.md,.markdown,.txt,.html,.htm";

type FileRow = { key: string; name: string; state: "uploading" | "done" | "failed"; note: string };

function noteFor(outcome: IngestOutcome): Pick<FileRow, "state" | "note"> {
  const { result, message } = outcome;
  if (result === undefined) return { state: "failed", note: message };
  const { outcome: kind, document } = result;
  const { status, statusReason, isSensitive } = document;
  if (kind === "duplicate") return { state: "done", note: "Already in your knowledge base" };
  if (status === "ready") {
    return { state: "done", note: isSensitive ? "Added as a sensitive chat export" : "Added" };
  }
  return { state: "failed", note: statusReason ?? "Could not be added" };
}

type DialogProps = {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
  /** The collection new documents go into; undefined files them under All documents only. */
  collection: { id: string; name: string } | undefined;
};

const intoCollection = (collection: DialogProps["collection"]) =>
  collection === undefined ? "" : ` They go into ${collection.name}.`;

function UploadRows({ rows }: { rows: readonly FileRow[] }) {
  return (
    <ul aria-label="Uploads" className="mt-3 flex flex-col gap-2">
      {rows.map(({ key, name, state, note }) => (
        <li key={key} className="flex flex-col gap-0.5 text-sm">
          <span className="min-w-0 break-all font-medium">{name}</span>
          <span
            className={state === "failed" ? "text-danger" : "text-muted"}
            role={state === "failed" ? "alert" : undefined}
          >
            {note}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function UploadDialog(props: DialogProps) {
  const { open, onClose, onChanged, collection } = props;
  const [rows, setRows] = useState<FileRow[]>([]);
  const [leftOut, setLeftOut] = useState(0);
  const isUploading = rows.some(({ state }) => state === "uploading");
  const upload = async (files: File[]) => {
    setLeftOut(Math.max(0, files.length - MAX_FILES));
    const picked = files.slice(0, MAX_FILES).map((file, index) => ({
      file,
      row: {
        key: `${Date.now()}-${index}`,
        name: file.name,
        state: "uploading" as const,
        note: "Uploading",
      },
    }));
    setRows((current) => [...picked.map(({ row }) => row), ...current]);
    for (const { file, row } of picked) {
      const next = noteFor(await uploadDocument(file, collection?.id));
      setRows((current) =>
        current.map((item) => (item.key === row.key ? { ...item, ...next } : item)),
      );
      onChanged();
    }
  };
  const close = () => {
    // Should the browser close it anyway mid-upload, progress stays for when it is reopened.
    if (!isUploading) {
      setRows([]);
      setLeftOut(0);
    }
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      isDismissible={!isUploading}
      title="Upload documents"
      description={`PDF, Markdown, text or HTML, up to 10 MB each.${intoCollection(collection)}`}
      footer={
        <Button variant="primary" disabled={isUploading} onClick={close}>
          Done
        </Button>
      }
    >
      <Field id="knowledge-files" label="Files">
        <input
          id="knowledge-files"
          aria-label="Files to upload"
          type="file"
          multiple
          accept={ACCEPT}
          onChange={(event) => {
            void upload(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
          className="block w-full rounded-md border border-dashed border-border-strong bg-surface p-4 text-sm"
        />
      </Field>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
        <Badge tone="accent">Sensitive</Badge>
        WhatsApp chat exports (.txt from Export chat) are kept as sensitive data.
      </p>
      <p role="status" className="text-sm">
        {leftOut === 0
          ? ""
          : `Up to ${MAX_FILES} files at a time: ${leftOut === 1 ? "1 file was" : `${leftOut} files were`} left out. Add ${leftOut === 1 ? "it" : "them"} in another upload.`}
      </p>
      <UploadRows rows={rows} />
    </Dialog>
  );
}

export function UrlDialog(props: DialogProps) {
  const { open, onClose, onChanged, collection } = props;
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [isBusy, setBusy] = useState(false);
  const close = () => {
    setUrl("");
    setError(undefined);
    onClose();
  };
  const submit = async () => {
    setBusy(true);
    const outcome = await addUrl(url.trim(), collection?.id);
    setBusy(false);
    const { state, note } = noteFor(outcome);
    onChanged();
    if (state === "failed") {
      setError(note);
      return;
    }
    close();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Add a web page"
      description={`Sage reads the page once and keeps a copy. Only public https:// addresses.${intoCollection(collection)}`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={isBusy}
            disabled={url.trim() === ""}
            onClick={() => void submit()}
          >
            Add page
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (url.trim() !== "") void submit();
        }}
      >
        <Field id="knowledge-url" label="Web address" {...(error === undefined ? {} : { error })}>
          <TextInput
            id="knowledge-url"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={url}
            invalid={error !== undefined}
            onChange={(event) => {
              setUrl(event.target.value);
              setError(undefined);
            }}
          />
        </Field>
      </form>
    </Dialog>
  );
}
