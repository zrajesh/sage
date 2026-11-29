/**
 * Retry (KB-3). Responsibility: bring a failed document back: rebuild its search index, or fetch
 * a URL whose page never arrived. Public: retryDocument.
 */
import { isRetryable, type IngestResult } from "@/contracts/knowledge";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { existingResult, indexDocument, type Owner } from "./ingest";
import * as repository from "./repository";
import { ingestUrl } from "./url-ingest";

/** Retries a failed or interrupted document: rebuilds its index, or fetches a URL that had no content yet. */
export async function retryDocument(owner: Owner, id: string): Promise<IngestResult> {
  const { deps, userId } = owner;
  const document = await withOwner(deps.db, userId, (tx) => repository.findDocument(tx, id));
  if (document === undefined) {
    throw errors.notFound();
  }
  const { mediaType, sourceUrl, collectionId } = document;
  if (!isRetryable(document, Date.now())) {
    throw errors.conflict("not_retryable", "Only a failed or interrupted document can be retried.");
  }
  if (mediaType === null && sourceUrl !== null) {
    // A page that never arrived has no version to re-index: fetch it again.
    return await ingestUrl(owner, { url: sourceUrl, collectionId });
  }
  await withOwner(deps.db, userId, (tx) =>
    repository.setStatus(tx, { id, status: "processing", reason: null }),
  );
  await indexDocument(owner, id);
  const { document: fresh } = await existingResult(owner, id);
  return { outcome: "created", document: fresh };
}
