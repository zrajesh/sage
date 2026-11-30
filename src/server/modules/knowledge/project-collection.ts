/**
 * Project collections (design 04, section 8: the project's Documents tab). Responsibility: find or
 * make the one collection that holds a project's documents, list them, and file text such as a
 * saved status report there. The caller has already checked that the project is the owner's; the
 * (project, owner) foreign key refuses any other project anyway.
 * Public: projectDocuments, ensureProjectCollection, saveProjectText.
 */
import {
  MAX_COLLECTION_NAME,
  type Collection,
  type IngestResult,
  type ProjectDocuments,
} from "@/contracts/knowledge";
import type { Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { ingest, type Owner } from "./ingest";
import * as repository from "./repository";

/** How many alternative names to try when the owner already has a collection with the name. */
const NAME_ATTEMPTS = 5;

type CollectionRow = NonNullable<Awaited<ReturnType<typeof repository.collectionOfProject>>>;

function toCollection(row: CollectionRow): Collection {
  const { id, name, document_count: documentCount, created_at: createdAt } = row;
  return { id, name, documentCount, createdAt: createdAt.toISOString() };
}

/**
 * Names to try: the project's own name, then "(project)" variants, so an existing collection the
 * owner made by hand is never taken over.
 */
export function collectionNames(projectName: string): string[] {
  const suffixes = Array.from({ length: NAME_ATTEMPTS - 1 }, (_, index) =>
    index === 0 ? " (project)" : ` (project ${String(index + 1)})`,
  );
  return [
    projectName.slice(0, MAX_COLLECTION_NAME),
    ...suffixes.map((suffix) => projectName.slice(0, MAX_COLLECTION_NAME - suffix.length) + suffix),
  ];
}

async function ensureIn(
  tx: Tx,
  input: { userId: string; projectId: string; projectName: string },
): Promise<Collection> {
  const { userId, projectId, projectName } = input;
  await repository.lockProjectCollection(tx, projectId);
  const found = await repository.collectionOfProject(tx, projectId);
  if (found !== undefined) return toCollection(found);
  for (const name of collectionNames(projectName)) {
    const id = await repository.insertProjectCollection(tx, { userId, projectId, name });
    if (id !== undefined) {
      return { id, name, documentCount: 0, createdAt: new Date().toISOString() };
    }
  }
  throw errors.conflict(
    "collection_exists",
    "Collections with this project's name already exist. Rename one and try again.",
  );
}

/** The project's collection (null until the first document) and the documents filed in it. */
export async function projectDocuments(owner: Owner, projectId: string): Promise<ProjectDocuments> {
  const { deps, userId } = owner;
  return await withOwner(deps.db, userId, async (tx) => {
    const found = await repository.collectionOfProject(tx, projectId);
    if (found === undefined) return { collection: null, items: [] };
    const items = await repository.listDocuments(tx, { collectionId: found.id, limit: 200 });
    return { collection: toCollection(found), items };
  });
}

/** Finds the project's collection or makes it, named after the project. */
export async function ensureProjectCollection(
  owner: Owner,
  input: { projectId: string; projectName: string },
): Promise<Collection> {
  const { deps, userId } = owner;
  return await withOwner(deps.db, userId, (tx) => ensureIn(tx, { userId, ...input }));
}

/**
 * Files Markdown text in the project's collection as an ordinary document, so it is searchable and
 * readable in Knowledge. The same text twice is the same document (KB-2), which also makes a
 * repeated save harmless.
 */
export async function saveProjectText(
  owner: Owner,
  input: { projectId: string; projectName: string; fileName: string; text: string },
): Promise<IngestResult> {
  const { projectId, projectName, fileName, text } = input;
  const { id: collectionId } = await ensureProjectCollection(owner, { projectId, projectName });
  return await ingest(owner, {
    incoming: {
      fileName,
      bytes: new TextEncoder().encode(text),
      declaredType: "text/markdown",
      source: "upload",
      sourceUrl: null,
      collectionId,
    },
  });
}
