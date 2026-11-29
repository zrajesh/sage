/**
 * URL ingestion (KB-1). Responsibility: fetch a page through the guarded fetcher (SSRF rules in
 * platform/net) and hand it to ingestion. Public: ingestUrl.
 */
import type { IngestResult } from "@/contracts/knowledge";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { FetchRefusedError } from "@/server/platform/net/guarded-fetch";
import { ingest, MAX_TITLE, recordFailure, type Owner } from "./ingest";
import * as repository from "./repository";

function fileNameOf(url: URL): string {
  const { pathname, hostname } = url;
  const last = pathname.split("/").filter(Boolean).at(-1);
  let name = hostname;
  try {
    name = decodeURIComponent(last ?? hostname);
  } catch {
    // A malformed escape in the path: keep the host name as the file name.
  }
  return name.slice(0, MAX_TITLE) || hostname;
}

/**
 * Fetches a page through the guarded fetcher and ingests it. A page that was added before gets a
 * new version when its content changed. Refused addresses are an input error; a page that is
 * unavailable right now is recorded as a failed document so it can be retried.
 */
export async function ingestUrl(
  owner: Owner,
  input: { url: string; collectionId: string | null },
): Promise<IngestResult> {
  const { deps, userId } = owner;
  const { db, fetcher } = deps;
  const { url, collectionId } = input;
  let sourceUrl: string;
  try {
    sourceUrl = new URL(url).toString();
  } catch {
    throw errors.invalidInput("That is not a valid web address.", { fields: ["url"] });
  }
  // Checked before fetching, so a failed fetch can never record a document in a foreign collection.
  const existingId = await withOwner(db, userId, async (tx) => {
    if (collectionId !== null && !(await repository.collectionExists(tx, collectionId))) {
      throw errors.invalidInput("That collection does not exist.", { fields: ["collectionId"] });
    }
    return await repository.documentWithUrl(tx, sourceUrl);
  });
  let page;
  try {
    page = await fetcher.fetch(sourceUrl);
  } catch (error) {
    if (!(error instanceof FetchRefusedError)) {
      throw error;
    }
    const { kind, message: reason } = error;
    if (kind === "refused") {
      throw errors.invalidInput(reason, { fields: ["url"] });
    }
    const incoming = {
      fileName: sourceUrl,
      bytes: new Uint8Array(),
      source: "url" as const,
      sourceUrl,
      collectionId,
    };
    return await recordFailure(owner, {
      incoming,
      existingId,
      status: "failed",
      reason,
    });
  }
  const { bytes, mediaType } = page;
  return await ingest(owner, {
    incoming: {
      fileName: fileNameOf(new URL(sourceUrl)),
      bytes,
      declaredType: mediaType,
      source: "url",
      sourceUrl,
      collectionId,
    },
    existingId,
  });
}
