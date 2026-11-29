/**
 * Reading view (KB-6, design 04 section 12). Responsibility: turn a document's stored passages
 * into reading order without the overlap chunking adds between neighbours, so the text reads once
 * while every passage keeps its own anchor for citations. Public: readingPassages, loadDocumentText.
 */
import type { DocumentText, ReadingPassage } from "@/contracts/knowledge";
import type { Tx } from "@/server/platform/db/tx";
import { findDocument } from "./repository";

/** Shorter shared runs are coincidence, not chunk overlap. */
const MIN_OVERLAP = 12;
const MAX_OVERLAP = 400;

type StoredPassage = {
  chunkId: string;
  page: number | null;
  heading: string | null;
  content: string;
};

/** Length of the longest start of `next` that `previous` ends with, when it ends on a word. */
function overlapLength(previous: string, next: string): number {
  const longest = Math.min(MAX_OVERLAP, previous.length, next.length - 1);
  for (let length = longest; length >= MIN_OVERLAP; length -= 1) {
    const isWordEnd = /\s/.test(next.charAt(length));
    if (isWordEnd && previous.endsWith(next.slice(0, length))) {
      return length;
    }
  }
  return 0;
}

export function readingPassages(stored: readonly StoredPassage[]): ReadingPassage[] {
  return stored.map(({ chunkId, page, heading, content }, index) => {
    const { page: previousPage, content: previousContent = "" } = stored[index - 1] ?? {};
    const isSamePage = index > 0 && previousPage === page;
    const cut = isSamePage ? overlapLength(previousContent, content) : 0;
    return { chunkId, page, heading, text: content.slice(cut).trim() };
  });
}

type VersionRow = {
  id: string;
  file_name: string;
  page_count: number | null;
  embedding_model: string | null;
};

/** The current version's metadata and passages; undefined when the document does not exist. */
export async function loadDocumentText(tx: Tx, id: string): Promise<DocumentText | undefined> {
  const document = await findDocument(tx, id);
  if (document === undefined) {
    return undefined;
  }
  const [version] = await tx<VersionRow[]>`
    select v.id, v.file_name, v.page_count,
      (select e.model from document_chunks c join document_embeddings e on e.chunk_id = c.id
        where c.version_id = v.id order by e.created_at desc limit 1) as embedding_model
    from document_versions v join documents d on d.id = v.document_id
    where d.id = ${id} and v.version = d.current_version`;
  const { id: versionId = null, file_name: fileName = document.title } = version ?? {};
  const { page_count: pageCount = null, embedding_model: embeddingModel = null } = version ?? {};
  const rows = await tx<StoredPassage[]>`
    select id as "chunkId", page, heading, content from document_chunks
    where version_id = ${versionId} order by position`;
  return { document, fileName, pageCount, embeddingModel, passages: readingPassages(rows) };
}
