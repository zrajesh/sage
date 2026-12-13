/**
 * Knowledge module's surface for other modules (the lint rule allows only this file to be imported
 * from outside). Public: documentLabel, anySensitiveDocument, the project collection functions (projectDocumentsOf,
 * projectCollectionOf, saveToProject), and the chat citation functions from citations.ts:
 * knowledgeSources, knowledgeRules, knowledgeData, knowledgeDataClass, resolveCitations, citationsIn, type KnowledgeSource,
 * htmlToText for reading fetched web pages, saveResearchReport for finished reports (the research
 * agent), removeResearchReport for a report filed by a run that was cancelled meanwhile, and
 * storedFileBytes for the monitoring screen's storage meter, and queueStaleReindexForOwners for the
 * daily schedule (KB-8, ADR-108).
 * Project collection writes spend the same per-owner budgets as the Knowledge routes (limits.ts).
 */
import type { Collection, IngestResult, ProjectDocuments } from "@/contracts/knowledge";
import { listOwnerIds } from "@/server/platform/db/owners";
import type { Db, Tx } from "@/server/platform/db/tx";
import { log } from "@/server/platform/http/logger";
import { ensureProjectCollection, projectDocuments, saveProjectText } from "./project-collection";
import {
  collectionExists as hasCollection,
  findDocument,
  hasSensitiveDocument,
} from "./repository";
import { spendKnowledgeBudget } from "./limits";
import { removeDocument } from "./library";
import { saveResearchText } from "./research-collection";
import { queueStaleReindex } from "./maintenance";
import { knowledgeOwner } from "./runtime";

export {
  citationsIn,
  knowledgeData,
  knowledgeDataClass,
  knowledgeRules,
  knowledgeSources,
  resolveCitations,
  type KnowledgeSource,
} from "./citations";
export { htmlToText } from "./html-text";

/** The id and title of one of the owner's documents, for links from other screens. */
export async function documentLabel(
  tx: Tx,
  id: string,
): Promise<{ id: string; title: string } | undefined> {
  const found = await findDocument(tx, id);
  return found === undefined ? undefined : { id, title: found.title };
}

/**
 * Whether any of these documents (a chat's document and the ones its replies cited) is sensitive, so
 * work that reads the chat routes with the sensitive data class (ADR-051).
 */
export async function anySensitiveDocument(tx: Tx, ids: readonly string[]): Promise<boolean> {
  return await hasSensitiveDocument(tx, ids);
}

/** A project's collection and documents; the caller has checked the project is the owner's. */
export async function projectDocumentsOf(
  userId: string,
  projectId: string,
): Promise<ProjectDocuments> {
  return await projectDocuments(knowledgeOwner(userId), projectId);
}

/** Finds or makes the collection that holds a project's documents. */
export async function projectCollectionOf(
  userId: string,
  project: { projectId: string; projectName: string },
): Promise<Collection> {
  await spendKnowledgeBudget(userId, "collections");
  return await ensureProjectCollection(knowledgeOwner(userId), project);
}

/** Files Markdown text, such as a status report, in the project's collection. */
export async function saveToProject(
  userId: string,
  input: { projectId: string; projectName: string; fileName: string; text: string },
): Promise<IngestResult> {
  await spendKnowledgeBudget(userId, "upload");
  return await saveProjectText(knowledgeOwner(userId), input);
}

/** Whether one of the owner's collections has this id (another owner's never counts). */
export async function collectionExists(tx: Tx, id: string): Promise<boolean> {
  return await hasCollection(tx, id);
}

/** Files a finished research report in the chosen collection, else in "Research reports". */
export async function saveResearchReport(
  userId: string,
  input: { fileName: string; text: string; collectionId: string | null },
): Promise<IngestResult> {
  return await saveResearchText(knowledgeOwner(userId), input);
}

/** Deletes a report a run filed just before it was cancelled (hard delete, like the owner's). */
export async function removeResearchReport(userId: string, documentId: string): Promise<void> {
  await removeDocument(knowledgeOwner(userId), documentId);
}

/** Bytes of every stored original file version the owner keeps (the files store holds one per version). */
export async function storedFileBytes(tx: Tx): Promise<number> {
  const [row] = await tx<{ bytes: string }[]>`
    select coalesce(sum(byte_size), 0)::text as bytes from document_versions`;
  return Number(row?.bytes ?? 0);
}

/**
 * Queues a re-index of every owner's documents that were indexed with an older embedding model, from
 * the daily schedule (KB-8). One owner's failure is logged and never stops the others. Returns how
 * many re-indexes were newly queued.
 */
export async function queueStaleReindexForOwners(db: Db): Promise<number> {
  let queued = 0;
  for (const userId of await listOwnerIds(db)) {
    queued += await queueStaleReindex(knowledgeOwner(userId)).catch((error: unknown) => {
      log("warn", "knowledge.reindex_queue_failed", {
        userId,
        causeName: error instanceof Error ? error.name : typeof error,
      });
      return 0;
    });
  }
  return queued;
}
