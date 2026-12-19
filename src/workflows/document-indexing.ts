/**
 * Document indexing workflow (KB-1, WF-3, ADR-041). Responsibility: finish indexing a saved document
 * version whose upload request stopped before indexing it. Input is ids only. A document that is gone
 * ends the work quietly (indexing finds no passages); an indexing failure is shown on the document
 * as "failed" with Retry, as it is for an upload. Re-running is safe: only passages without vectors
 * are embedded. Work queued by the daily schedule after the embedding model changed (`reindex`, KB-8,
 * ADR-108) rebuilds the document's vectors only while they are still from an older model.
 * Public: indexDocumentVersion.
 */
import * as z from "zod/mini";
import { indexDocument } from "@/server/modules/knowledge/ingest";
import { reindexIfStale } from "@/server/modules/knowledge/maintenance";
import { knowledgeOwner } from "@/server/modules/knowledge/runtime";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";

const inputSchema = z.object({
  documentId: z.uuid(),
  versionId: z.uuid(),
  reindex: z.optional(z.literal("true")),
});

export const indexDocumentVersion: WorkflowHandler = async ({ userId, input }) => {
  const { success, data } = inputSchema.safeParse(input);
  if (!success) {
    throw new PermanentWorkflowError("invalid_input");
  }
  const { documentId, reindex } = data;
  const owner = knowledgeOwner(userId);
  await (reindex === undefined
    ? indexDocument(owner, documentId)
    : reindexIfStale(owner, documentId));
};
