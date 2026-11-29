/**
 * Vector search helpers for pgvector. Responsibility: the text form of a vector and the session
 * setting that lets an HNSW index answer a filtered nearest-neighbour query.
 * Public: vectorLiteral, enableIterativeIndexScan.
 * An HNSW index only serves `order by embedding <=> q limit n` with nothing else in the order by.
 * Row-level security and the callers' filters drop rows after the index scan, so without iterative
 * scanning a filtered query could return fewer than n rows even though more matches exist.
 */
import type { Tx } from "./tx";

/** pgvector's text input form, for a `::vector` parameter. */
export function vectorLiteral(vector: readonly number[]): string {
  return `[${vector.join(",")}]`;
}

/**
 * Lets the HNSW scan keep going until the filtered query has its rows (pgvector 0.8). Local to the
 * current transaction. Relaxed order can return neighbours slightly out of order, so callers put
 * the index scan in a materialized CTE and sort its few rows by distance again outside it.
 */
export async function enableIterativeIndexScan(tx: Tx): Promise<void> {
  await tx`select set_config('hnsw.iterative_scan', 'relaxed_order', true)`;
}
