"use client";
/**
 * Documents tab (design 04, section 8): the project's knowledge collection. "Add document" makes
 * the collection on first use (named after the project) and opens the Knowledge upload dialog for
 * it; rows keep their Retry and Delete actions.
 */
import Link from "next/link";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { Collection } from "@/contracts/knowledge";
import { UploadDialog } from "@/features/knowledge/add-dialogs";
import { DeleteDocumentDialog, useDocumentActions } from "@/features/knowledge/document-actions";
import { DocumentRow } from "@/features/knowledge/document-row";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { ensureProjectCollection, fetchProjectDocuments } from "./api";
import { NoneYet, TabSection } from "./item-list";

function useUploadTarget(projectId: string) {
  const toast = useToast();
  const [target, setTarget] = useState<Collection | undefined>(undefined);
  const [isOpening, setOpening] = useState(false);
  const open = async () => {
    setOpening(true);
    const { collection, message } = await ensureProjectCollection(projectId);
    setOpening(false);
    if (collection === undefined) {
      toast({ tone: "danger", title: "Could not add a document", description: message });
      return;
    }
    setTarget(collection);
  };
  const close = () => {
    setTarget(undefined);
  };
  return { target, isOpening, open, close };
}

export function DocumentsTab({ projectId }: { projectId: string }) {
  const load = useCallback(() => fetchProjectDocuments(projectId), [projectId]);
  const { view, reload } = useLoad(load);
  const { busyId, pending, setPending, retry, remove } = useDocumentActions(reload);
  const { target, isOpening, open, close } = useUploadTarget(projectId);
  return (
    <TabSection
      title="Documents"
      action={
        <Button size="sm" variant="primary" loading={isOpening} onClick={() => void open()}>
          Add document
        </Button>
      }
    >
      <LoadView view={view} what="project documents" onRetry={() => void reload()}>
        {({ collection, items }) =>
          items.length === 0 ? (
            <NoneYet>
              No documents yet. Add notes, PDFs or saved status reports and Sage can answer from
              them.
            </NoneYet>
          ) : (
            <>
              {collection === null ? null : (
                <p className="text-sm text-muted">
                  Kept in the collection{" "}
                  <Link href="/knowledge" className="font-medium text-text underline">
                    {collection.name}
                  </Link>{" "}
                  in Knowledge.
                </p>
              )}
              <ul aria-label="Project documents">
                {items.map((item) => (
                  <DocumentRow
                    key={item.id}
                    item={item}
                    isBusy={busyId === item.id}
                    onRetry={(row) => void retry(row)}
                    onDelete={setPending}
                  />
                ))}
              </ul>
            </>
          )
        }
      </LoadView>
      <UploadDialog
        open={target !== undefined}
        onClose={close}
        onChanged={() => void reload()}
        collection={target}
      />
      <DeleteDocumentDialog
        pending={pending}
        onClose={() => {
          setPending(undefined);
        }}
        onConfirm={() => void remove()}
      />
    </TabSection>
  );
}
