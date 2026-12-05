/**
 * Knowledge search (KB-5, KB-6, KB-9). Responsibility: find the passages that answer a question.
 * Pipeline: SQL filter (current version of ready documents, optional collection or document) ->
 * keyword search and vector search -> reciprocal rank fusion -> snippet around the first match.
 * Public: searchPassages, snippetOf, passageTerms, type PassageHit.
 * Passages are untrusted document text: callers show them or hand them to the model as delimited
 * data, never as instructions. Vectors only help ranking: when embeddings fail, keyword search
 * alone still answers. An empty result means the knowledge base does not hold the answer (KB-9).
 */
import type { Tx } from "@/server/platform/db/tx";
import { enableIterativeIndexScan, vectorLiteral } from "@/server/platform/db/vector";
import type { EmbeddingProvider } from "@/server/platform/embeddings/types";

const RRF_K = 60;
const SEARCH_LIMIT = 30;
/** Nearest neighbours below this cosine similarity are noise; tune against the real embedding model. */
const MIN_SIMILARITY = 0.25;
const DEFAULT_LIMIT = 10;
const SNIPPET_CHARS = 280;
const MAX_TERMS = 12;

export type PassageFilter = {
  collectionId?: string | undefined;
  documentId?: string | undefined;
};

export type PassageHit = {
  chunkId: string;
  documentId: string;
  title: string;
  page: number | null;
  heading: string | null;
  position: number;
  content: string;
  snippet: string;
  score: number;
  /** From a sensitive document (MSG-2): a model call that reads it is labelled sensitive. */
  isSensitive: boolean;
};

/** Lower-case words of two or more letters or digits, deduplicated; safe to put in a tsquery. */
export function passageTerms(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  return [...new Set(words)].slice(0, MAX_TERMS);
}

/** A window of the passage around the first query term, cut at word boundaries. */
export function snippetOf(content: string, terms: readonly string[]): string {
  const flat = content
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (flat.length <= SNIPPET_CHARS) {
    return flat;
  }
  const lower = flat.toLowerCase();
  const hits = terms.map((term) => lower.indexOf(term)).filter((index) => index >= 0);
  const first = hits.length === 0 ? 0 : Math.min(...hits);
  const start = Math.max(0, first - Math.floor(SNIPPET_CHARS / 3));
  const end = Math.min(flat.length, start + SNIPPET_CHARS);
  const from = start === 0 ? 0 : flat.indexOf(" ", start) + 1;
  const toSpace = end === flat.length ? end : flat.lastIndexOf(" ", end);
  const to = toSpace > from ? toSpace : end;
  return `${from > 0 ? "…" : ""}${flat.slice(from, to)}${to < flat.length ? "…" : ""}`;
}

type Row = {
  chunk_id: string;
  document_id: string;
  title: string;
  page: number | null;
  heading: string | null;
  position: number;
  content: string;
  is_sensitive: boolean;
};

/** Current version of ready documents only, narrowed by the optional filter. */
const ELIGIBLE = `from document_chunks c
  join document_versions v on v.id = c.version_id
  join documents d on d.id = v.document_id and d.current_version = v.version
  where d.status = 'ready'`;

const COLUMNS = `c.id as chunk_id, d.id as document_id, d.title, c.page, c.heading, c.position,
  c.content, d.is_sensitive`;

async function keywordRows(tx: Tx, input: { terms: string[]; filter: PassageFilter }) {
  const { terms, filter } = input;
  const { collectionId = null, documentId = null } = filter;
  if (terms.length === 0) {
    return [];
  }
  const expression = terms.join(" | ");
  return await tx<Row[]>`
    select ${tx.unsafe(COLUMNS)} ${tx.unsafe(ELIGIBLE)}
      and (${collectionId}::uuid is null or d.collection_id = ${collectionId})
      and (${documentId}::uuid is null or d.id = ${documentId})
      and c.search @@ to_tsquery('simple', ${expression})
    order by ts_rank(c.search, to_tsquery('simple', ${expression})) desc, c.id
    limit ${SEARCH_LIMIT}`;
}

async function vectorRows(
  tx: Tx,
  input: { query: string; filter: PassageFilter; embeddings: EmbeddingProvider },
) {
  const { query, filter, embeddings } = input;
  const { collectionId = null, documentId = null } = filter;
  const [vector] = await embeddings.embed([query]);
  if (vector === undefined) {
    return [];
  }
  const literal = vectorLiteral(vector);
  await enableIterativeIndexScan(tx);
  // The CTE has the shape the HNSW index serves (order by distance, limit), with eligibility
  // checked per row as the scan goes. It is materialized so the outer sort restores exact order,
  // which relaxed iterative scanning does not guarantee (pgvector documentation).
  return await tx<Row[]>`
    with nearest as materialized (
      select e.chunk_id, e.embedding <=> ${literal}::vector as distance
      from document_embeddings e
      where e.model = ${embeddings.id} and exists (
        select 1 ${tx.unsafe(ELIGIBLE)} and c.id = e.chunk_id
          and (${collectionId}::uuid is null or d.collection_id = ${collectionId})
          and (${documentId}::uuid is null or d.id = ${documentId}))
      order by e.embedding <=> ${literal}::vector
      limit ${SEARCH_LIMIT})
    select ${tx.unsafe(COLUMNS)} from nearest
    join document_chunks c on c.id = nearest.chunk_id
    join document_versions v on v.id = c.version_id
    join documents d on d.id = v.document_id
    where nearest.distance < ${1 - MIN_SIMILARITY}
    order by nearest.distance, c.id`;
}

export type SearchInput = {
  query: string;
  embeddings: EmbeddingProvider;
  filter?: PassageFilter;
  limit?: number;
};

/** Ranked passages for the query; empty when nothing in the knowledge base matches. */
export async function searchPassages(tx: Tx, input: SearchInput): Promise<PassageHit[]> {
  const { query, embeddings, filter = {}, limit = DEFAULT_LIMIT } = input;
  const terms = passageTerms(query);
  if (terms.length === 0) {
    return [];
  }
  const keyword = await keywordRows(tx, { terms, filter });
  const vector = await vectorRows(tx, { query, filter, embeddings }).catch(() => []);
  const rows = new Map<string, Row>();
  const scores = new Map<string, number>();
  for (const list of [keyword, vector]) {
    list.forEach((row, index) => {
      const { chunk_id: id } = row;
      rows.set(id, row);
      scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_K + index + 1));
    });
  }
  return [...scores.entries()]
    .sort(
      ([firstId, first], [secondId, second]) => second - first || firstId.localeCompare(secondId),
    )
    .slice(0, limit)
    .flatMap(([id, score]) => {
      const row = rows.get(id);
      if (row === undefined) {
        return [];
      }
      const { document_id: documentId, title, page, heading, position, content } = row;
      const { is_sensitive: isSensitive } = row;
      const snippet = snippetOf(content, terms);
      const hit = { chunkId: id, documentId, title, page, heading, position, content, snippet };
      return [{ ...hit, score, isSensitive }];
    });
}
