/**
 * Knowledge runtime wiring. Responsibility: build the ingestion dependencies once from
 * configuration. Public: knowledgeOwner(userId).
 */
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { createProviders } from "@/server/platform/providers";
import type { KnowledgeDeps, Owner } from "./ingest";

let shared: KnowledgeDeps | undefined;

export function knowledgeOwner(userId: string): Owner {
  if (shared === undefined) {
    const { files, embeddings, web } = createProviders(getConfig());
    shared = { db: getDb(), files, embeddings, fetcher: web };
  }
  return { deps: shared, userId };
}
