"use client";
/**
 * Knowledge screen (design 04, section 11): the owner's documents with their ingestion status,
 * upload, add a web page, retry a failed document, delete one with its original, and search.
 */
import { useCallback, useEffect, useState } from "react";
import type { DocumentItem } from "@/contracts/knowledge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState, Skeleton } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { UploadDialog, UrlDialog } from "./add-dialogs";
import { deleteDocument, fetchDocuments, retryDocument } from "./api";
import { DocumentRow } from "./document-row";
import { SearchForm, SearchResults, useKnowledgeSearch } from "./search-results";

type Items = DocumentItem[] | undefined | "loading";

function useDocuments() {
  const [items, setItems] = useState<Items>("loading");
  const reload = useCallback(async () => {
    setItems(await fetchDocuments());
  }, []);
  useEffect(() => {
    let isCurrent = true;
    void fetchDocuments().then((list) => {
      if (isCurrent) setItems(list);
    });
    return () => {
      isCurrent = false;
    };
  }, []);
  return { items, reload };
}

function useActions(reload: () => Promise<void>) {
  const toast = useToast();
  const [busyId, setBusyId] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState<DocumentItem | undefined>(undefined);
  const retry = async ({ id }: DocumentItem) => {
    setBusyId(id);
    const { result, message } = await retryDocument(id);
    setBusyId(undefined);
    if (result === undefined) {
      toast({ tone: "danger", title: "Retry did not work", description: message });
    }
    await reload();
  };
  const remove = async () => {
    if (pending === undefined) return;
    const { id } = pending;
    setPending(undefined);
    setBusyId(id);
    const isDeleted = await deleteDocument(id);
    setBusyId(undefined);
    if (!isDeleted) toast({ tone: "danger", title: "Could not delete the document" });
    await reload();
  };
  return { busyId, pending, setPending, retry, remove };
}

function DocumentList(props: {
  items: Items;
  busyId: string | undefined;
  onRetry: (item: DocumentItem) => void;
  onDelete: (item: DocumentItem) => void;
  onUpload: () => void;
}) {
  const { items, busyId, onRetry, onDelete, onUpload } = props;
  if (items === "loading") return <Skeleton className="h-16 w-full" />;
  if (items === undefined) {
    return (
      <p role="alert" className="text-danger">
        Could not load your documents.
      </p>
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        title="No documents yet"
        description="Upload notes, PDFs or web pages and Sage can answer from them."
        action={
          <Button variant="primary" onClick={onUpload}>
            Upload
          </Button>
        }
      />
    );
  }
  return (
    <ul aria-label="Documents">
      {items.map((item) => (
        <DocumentRow
          key={item.id}
          item={item}
          isBusy={busyId === item.id}
          onRetry={onRetry}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}

export function KnowledgeScreen() {
  const { items, reload } = useDocuments();
  const { busyId, pending, setPending, retry, remove } = useActions(reload);
  const { state: search, run: runSearch } = useKnowledgeSearch();
  const [dialog, setDialog] = useState<"upload" | "url" | undefined>(undefined);
  const closeDialog = () => {
    setDialog(undefined);
  };
  const changed = () => void reload();
  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Knowledge</h1>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setDialog("url");
            }}
          >
            Add URL
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setDialog("upload");
            }}
          >
            Upload
          </Button>
        </div>
      </div>
      <SearchForm onSearch={(query) => void runSearch(query)} />
      {search.kind === "idle" ? (
        <DocumentList
          items={items}
          busyId={busyId}
          onRetry={(item) => void retry(item)}
          onDelete={setPending}
          onUpload={() => {
            setDialog("upload");
          }}
        />
      ) : (
        <SearchResults state={search} />
      )}
      <UploadDialog open={dialog === "upload"} onClose={closeDialog} onChanged={changed} />
      <UrlDialog open={dialog === "url"} onClose={closeDialog} onChanged={changed} />
      <ConfirmDialog
        open={pending !== undefined}
        title="Delete this document?"
        description="Its text, search index and stored original are removed for good."
        confirmLabel="Delete document"
        onClose={() => {
          setPending(undefined);
        }}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
