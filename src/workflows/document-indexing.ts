/**
 * Document indexing workflow (KB-1, WF-3, ADR-041). Responsibility: finish indexing a saved document
 * version whose upload request stopped before indexing it. Input is ids only. A document that is gone
 * ends the work quietly (indexing finds no passages); an indexing failure is shown on the document
 * as "failed" with Retry, as it is for an upload. Re-running is safe: only passages without vectors
 * are embedded.
 * Public: indexDocumentVersion.
 */
import { z } from "zod";
import { indexDocument } from "@/server/modules/knowledge/ingest";
import { knowledgeOwner } from "@/server/modules/knowledge/runtime";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";

const inputSchema = z.object({ documentId: z.uuid(), versionId: z.uuid() });

export const indexDocumentVersion: WorkflowHandler = async ({ userId, input }) => {
  const { success, data } = inputSchema.safeParse(input);
  if (!success) {
    throw new PermanentWorkflowError("invalid_input");
  }
  await indexDocument(knowledgeOwner(userId), data.documentId);
};
