/** Document screen. */
import { notFound } from "next/navigation";
import * as z from "zod/mini";
import { DocumentView } from "@/features/knowledge/document-view";

export default async function DocumentPage({
  params,
}: {
  params: Promise<{ documentId: string }>;
}) {
  const { documentId } = await params;
  if (!z.uuid().safeParse(documentId).success) notFound();
  return <DocumentView id={documentId} />;
}
