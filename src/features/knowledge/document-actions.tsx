"use client";
/**
 * Retry and delete for document rows, shared by the Knowledge screen and a project's Documents tab:
 * one row busy at a time, a toast when Sage refuses, and a confirmation before a hard delete.
 */
import { useState } from "react";
import type { DocumentItem } from "@/contracts/knowledge";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { deleteDocument, retryDocument } from "./api";

export function useDocumentActions(reload: () => Promise<void>) {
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

export function DeleteDocumentDialog(props: {
  pending: DocumentItem | undefined;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { pending, onClose, onConfirm } = props;
  return (
    <ConfirmDialog
      open={pending !== undefined}
      title="Delete this document?"
      description="Its text, search index and stored original are removed for good."
      confirmLabel="Delete document"
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
