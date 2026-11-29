"use client";
/**
 * Knowledge screen (design 04, section 11): the owner's documents with their ingestion status,
 * upload, add a web page, retry a failed document, delete one with its original, and search.
 */
import { useCallback, useState } from "react";
import type { Collection, DocumentItem } from "@/contracts/knowledge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { LoadView, RefreshIndicator } from "@/features/shell/load-view";
import { loadedValue, useLoad, type LoadView as LoadViewState } from "@/features/shell/use-load";
import { UploadDialog, UrlDialog } from "./add-dialogs";
import { deleteDocument, fetchCollections, fetchDocuments, retryDocument } from "./api";
import { CollectionsNav } from "./collections-nav";
import { DocumentList } from "./document-list";
import { SearchForm, SearchResults, useKnowledgeSearch, type SearchState } from "./search-results";

const NO_COLLECTIONS: readonly Collection[] = [];

/** Documents of the chosen collection (all when undefined) and the collection list with counts. */
function useLibrary() {
  const [collectionId, setCollectionId] = useState<string | undefined>(undefined);
  const load = useCallback(() => fetchDocuments(collectionId), [collectionId]);
  const { view, reload: reloadDocuments } = useLoad(load);
  // A failed count refresh keeps the counts already shown.
  const { view: collectionsView, reload: reloadCollections } = useLoad(fetchCollections);
  const collections = loadedValue(collectionsView) ?? NO_COLLECTIONS;
  const reload = useCallback(async () => {
    await Promise.all([reloadDocuments(), reloadCollections()]);
  }, [reloadDocuments, reloadCollections]);
  // Choosing a collection also refreshes the counts, and a new collection must appear in the list.
  const select = useCallback(
    (id: string | undefined) => {
      setCollectionId(id);
      void reloadCollections();
    },
    [reloadCollections],
  );
  return { collectionId, select, view, collections, reload };
}

function KnowledgeHeader(props: {
  view: LoadViewState<DocumentItem[]>;
  onAdd: (kind: "upload" | "url") => void;
}) {
  const { view, onAdd } = props;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold">Knowledge</h1>
        <RefreshIndicator view={view} />
      </div>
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
  const { collectionId, select, view, collections, reload } = useLibrary();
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
      <KnowledgeHeader view={view} onAdd={setDialog} />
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
            <LoadView view={view} what="your documents" onRetry={changed}>
              {(items) => (
                <DocumentList
                  items={items}
                  busyId={busyId}
                  onRetry={(item) => void retry(item)}
                  onDelete={setPending}
                  onUpload={() => {
                    setDialog("upload");
                  }}
                />
              )}
            </LoadView>
          ) : (
            <SearchResults
              state={search}
              onRetry={(query) => void runSearch(query, collectionId)}
            />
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
