"use client";
/**
 * Knowledge screen (design 04, section 11): the owner's documents with their ingestion status,
 * upload, add a web page, retry a failed document, delete one with its original, and search.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Collection, DocumentItem } from "@/contracts/knowledge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { UploadDialog, UrlDialog } from "./add-dialogs";
import { deleteDocument, fetchCollections, fetchDocuments, retryDocument } from "./api";
import { CollectionsNav } from "./collections-nav";
import { DocumentList, type Items } from "./document-list";
import { SearchForm, SearchResults, useKnowledgeSearch, type SearchState } from "./search-results";

/** Documents of the chosen collection (all when undefined) and the collection list with counts. */
function useLibrary() {
  const [collectionId, setCollectionId] = useState<string | undefined>(undefined);
  const [items, setItems] = useState<Items>("loading");
  const [collections, setCollections] = useState<Collection[]>([]);
  const ticket = useRef(0);
  const fetchLibrary = useCallback((id: string | undefined) => {
    ticket.current += 1;
    const mine = ticket.current;
    return Promise.all([fetchDocuments(id), fetchCollections()]).then(([documents, list]) => {
      if (mine !== ticket.current) return;
      setItems(documents);
      if (list !== undefined) setCollections(list);
    });
  }, []);
  const reload = useCallback(() => fetchLibrary(collectionId), [fetchLibrary, collectionId]);
  useEffect(() => {
    void fetchLibrary(collectionId);
    return () => {
      ticket.current += 1;
    };
  }, [fetchLibrary, collectionId]);
  const select = (id: string | undefined) => {
    setItems("loading");
    setCollectionId(id);
  };
  return { collectionId, select, items, collections, reload };
}

function KnowledgeHeader({ onAdd }: { onAdd: (kind: "upload" | "url") => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold">Knowledge</h1>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            onAdd("url");
          }}
        >
          Add URL
        </Button>
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            onAdd("upload");
          }}
        >
          Upload
        </Button>
      </div>
    </div>
  );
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

/** The query of the search on screen, or undefined when none is showing. */
function shownQuery(search: SearchState): string | undefined {
  switch (search.kind) {
    case "idle":
      return undefined;
    case "loading":
    case "failed":
    case "done": {
      const { query } = search;
      return query;
    }
  }
}

export function KnowledgeScreen() {
  const { collectionId, select, items, collections, reload } = useLibrary();
  const collection = collections.find(({ id }) => id === collectionId);
  const { busyId, pending, setPending, retry, remove } = useActions(reload);
  const { state: search, run: runSearch } = useKnowledgeSearch();
  const [dialog, setDialog] = useState<"upload" | "url" | undefined>(undefined);
  const closeDialog = () => {
    setDialog(undefined);
  };
  const changed = () => void reload();
  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-6">
      <KnowledgeHeader onAdd={setDialog} />
      <div className="flex flex-col gap-6 lg:flex-row">
        <CollectionsNav
          collections={collections}
          selectedId={collectionId}
          onSelect={(id) => {
            select(id);
            const query = shownQuery(search);
            if (query !== undefined) void runSearch(query, id);
          }}
          onCreated={({ id }) => {
            select(id);
          }}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <SearchForm onSearch={(query) => void runSearch(query, collectionId)} />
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
        </div>
      </div>
      <UploadDialog
        open={dialog === "upload"}
        onClose={closeDialog}
        onChanged={changed}
        collection={collection}
      />
      <UrlDialog
        open={dialog === "url"}
        onClose={closeDialog}
        onChanged={changed}
        collection={collection}
      />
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
