/**
 * Simulated embeddings: deterministic bag-of-words hashing into a unit vector, so texts that
 * share words are measurably closer. Matches the production dimension (bge-m3: 1024).
 * Public: createSimulatedEmbeddings(), cosineSimilarity(a, b).
 */
import { createHash } from "node:crypto";
import type { EmbeddingProvider } from "./types";

export const EMBEDDING_DIMENSIONS = 1024;

function bucketOf(word: string): number {
  const digest = createHash("sha256").update(word).digest();
  return digest.readUInt32BE(0) % EMBEDDING_DIMENSIONS;
}

function embedOne(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const bucket = bucketOf(word);
    vector[bucket] = (vector[bucket] ?? 0) + 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return norm === 0 ? vector : vector.map((value) => value / norm);
}

export function cosineSimilarity(first: number[], second: number[]): number {
  return first.reduce((sum, value, index) => sum + value * (second[index] ?? 0), 0);
}

export function createSimulatedEmbeddings(): EmbeddingProvider {
  return {
    id: "simulated-embeddings",
    dimensions: EMBEDDING_DIMENSIONS,
    embed: (texts) => Promise.resolve(texts.map(embedOne)),
  };
}
