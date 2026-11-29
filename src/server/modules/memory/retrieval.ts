/**
 * Memory retrieval (MEM-9). Responsibility: find the memories that matter for a question.
 * Pipeline: SQL filter (owner, status, validity, type, project, never untrusted, sensitive only on
 * request) -> keyword search and vector search -> reciprocal rank fusion -> weight by trust and
 * recency -> drop duplicates -> fit a budget. Public: retrieveMemories, indexMissing,
 * fuseRanks, weightScore, retrievedContext.
 * Superseded, expired, rejected and deleted memories are never candidates. Vectors only help
 * ranking: if embeddings are unavailable, keyword search alone still answers.
 */
import type { EmbeddingProvider } from "@/server/platform/embeddings/types";
import type { Tx } from "@/server/platform/db/tx";
import { enableIterativeIndexScan, vectorLiteral } from "@/server/platform/db/vector";
import { normalizeContent } from "./lifecycle";

const RRF_K = 60;
const SEARCH_LIMIT = 20;
/** Nearest neighbours below this cosine similarity are noise; tune against the real embedding model. */
const MIN_SIMILARITY = 0.25;
const INDEX_BATCH = 50;
const DEFAULT_LIMIT = 8;
const DEFAULT_CHAR_BUDGET = 2000;
const HALF_LIFE_DAYS = 180;
const MS_PER_DAY = 86_400_000;
const TRUST_WEIGHT: Readonly<Record<string, number>> = {
  owner_stated: 1,
  observed: 0.9,
  inferred: 0.7,
};

export type RetrievalFilter = {
  memoryTypes?: string[] | undefined;
  projectId?: string | undefined;
  includeSensitive?: boolean | undefined;
};

export type Retrieved = {
  id: string;
  content: string;
  memoryType: string;
  trust: string;
  score: number;
};

/** Reciprocal rank fusion of ranked id lists: items high in either list rise. */
export function fuseRanks(lists: readonly (readonly string[])[]): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_K + index + 1));
    });
  }
  return scores;
}

/** Trust and recency change the order, never the membership: newer and more trusted rank higher. */
export function weightScore(input: {
  score: number;
  trust: string;
  updatedAt: Date;
  now: Date;
}): number {
  const { score, trust, updatedAt, now } = input;
  const ageDays = Math.max(0, (now.getTime() - updatedAt.getTime()) / MS_PER_DAY);
  const recency = 0.7 + 0.3 * 0.5 ** (ageDays / HALF_LIFE_DAYS);
  return score * (TRUST_WEIGHT[trust] ?? 0) * recency;
}

/** Words only, so the text can never alter the query's structure. */
function keywordQuery(text: string): string {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  return [...new Set(words)].slice(0, 12).join(" | ");
}

type Row = {
  id: string;
  content: string;
  memory_type: string;
  trust: string;
  updated_at: Date;
};

const ELIGIBLE = `m.status = 'active' and m.trust <> 'untrusted'
  and (m.valid_until is null or m.valid_until > now())
  and (m.valid_from is null or m.valid_from <= now())`;

async function eligibleRows(tx: Tx, filter: RetrievalFilter): Promise<Row[]> {
  const { memoryTypes, projectId, includeSensitive = false } = filter;
  return await tx<Row[]>`
    select m.id, m.content, m.memory_type, m.trust, m.updated_at from memories m
    where ${tx.unsafe(ELIGIBLE)}
      and (${includeSensitive} or m.sensitivity <> 'sensitive')
      and (${memoryTypes ?? null}::text[] is null or m.memory_type = any(${memoryTypes ?? null}::text[]))
      and (${projectId ?? null}::uuid is null or m.project_id = ${projectId ?? null})`;
}

/** Embeds active memories that have no vector yet, so search can use them. Returns how many. */
export async function indexMissing(
  tx: Tx,
  input: { userId: string; embeddings: EmbeddingProvider },
): Promise<number> {
  const { userId, embeddings } = input;
  const { id: model } = embeddings;
  const rows = await tx<{ id: string; content: string }[]>`
    select m.id, m.content from memories m
    where m.status = 'active'
      and not exists (select 1 from memory_embeddings e where e.memory_id = m.id and e.model = ${model})
    order by m.created_at desc limit ${INDEX_BATCH}`;
  if (rows.length === 0) {
    return 0;
  }
  const vectors = await embeddings.embed(rows.map(({ content }) => content));
  for (const [index, row] of rows.entries()) {
    const vector = vectors[index];
    if (vector !== undefined) {
      await tx`
        insert into memory_embeddings (memory_id, user_id, model, embedding)
        values (${row.id}, ${userId}, ${model}, ${vectorLiteral(vector)}::vector)
        on conflict (memory_id, model) do nothing`;
    }
  }
  return rows.length;
}

async function keywordRanking(tx: Tx, input: { query: string; allowed: string[] }) {
  const { query, allowed } = input;
  const expression = keywordQuery(query);
  if (expression === "" || allowed.length === 0) {
    return [];
  }
  const rows = await tx<{ id: string }[]>`
    select id from memories
    where id = any(${allowed}::uuid[]) and search @@ to_tsquery('simple', ${expression})
    order by ts_rank(search, to_tsquery('simple', ${expression})) desc, id
    limit ${SEARCH_LIMIT}`;
  return rows.map(({ id }) => id);
}

async function vectorRanking(
  tx: Tx,
  input: { query: string; allowed: string[]; embeddings: EmbeddingProvider },
) {
  const { query, allowed, embeddings } = input;
  if (allowed.length === 0) {
    return [];
  }
  const [vector] = await embeddings.embed([query]);
  if (vector === undefined) {
    return [];
  }
  const literal = vectorLiteral(vector);
  await enableIterativeIndexScan(tx);
  // Materialized, index-shaped CTE; the outer sort restores the exact order (see db/vector.ts).
  const rows = await tx<{ memory_id: string }[]>`
    with nearest as materialized (
      select memory_id, embedding <=> ${literal}::vector as distance from memory_embeddings
      where memory_id = any(${allowed}::uuid[]) and model = ${embeddings.id}
      order by embedding <=> ${literal}::vector
      limit ${SEARCH_LIMIT})
    select memory_id from nearest
    where distance < ${1 - MIN_SIMILARITY}
    order by distance, memory_id`;
  return rows.map(({ memory_id: id }) => id);
}

export type RetrieveInput = {
  query: string;
  embeddings: EmbeddingProvider;
  filter?: RetrievalFilter;
  limit?: number;
  charBudget?: number;
  now?: Date;
};

export type RetrieveResult = { items: Retrieved[]; omitted: number };

export async function retrieveMemories(tx: Tx, input: RetrieveInput): Promise<RetrieveResult> {
  const { query, embeddings, filter = {}, limit = DEFAULT_LIMIT } = input;
  const { charBudget = DEFAULT_CHAR_BUDGET, now = new Date() } = input;
  const eligible = await eligibleRows(tx, filter);
  const allowed = eligible.map(({ id }) => id);
  const keyword = await keywordRanking(tx, { query, allowed });
  const vector = await vectorRanking(tx, { query, allowed, embeddings }).catch(() => []);
  const fused = fuseRanks([keyword, vector]);
  const byId = new Map(eligible.map((row) => [row.id, row]));
  const ranked = [...fused.entries()]
    .flatMap(([id, score]) => {
      const row = byId.get(id);
      if (row === undefined) {
        return [];
      }
      const { trust, updated_at: updatedAt } = row;
      return [{ row, id, score: weightScore({ score, trust, updatedAt, now }) }];
    })
    .sort((first, second) => {
      const { score: firstScore, id: firstId } = first;
      const { score: secondScore, id: secondId } = second;
      return secondScore - firstScore || firstId.localeCompare(secondId);
    });
  const seen = new Set<string>();
  const items: Retrieved[] = [];
  let used = 0;
  let omitted = 0;
  for (const { row, score } of ranked) {
    const { id, content, memory_type: memoryType, trust } = row;
    const key = normalizeContent(content);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    if (items.length >= limit || used + content.length > charBudget) {
      omitted += 1;
      continue;
    }
    used += content.length;
    items.push({ id, content, memoryType, trust, score });
  }
  return { items, omitted };
}
