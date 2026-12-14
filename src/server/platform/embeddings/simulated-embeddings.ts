/**
 * Simulated embeddings: deterministic signed bag-of-words hashing (several buckets per word) into
 * a unit vector, so texts that share words are measurably closer and unrelated words rarely look
 * alike. Matches the production dimension (bge-m3: 1024).
 * Public: createSimulatedEmbeddings(), cosineSimilarity(a, b).
 */
import { createHash } from "node:crypto";
import type { EmbeddingProvider } from "./types";

export const EMBEDDING_DIMENSIONS = 1024;

/** Buckets per word. Spreading a word with random signs keeps a full match at the same score
 * while a chance collision between two different words counts for only a sixteenth of it, so a
 * one-word query never clears the search similarity floor through one stray collision. */
const BUCKETS_PER_WORD = 16;

/** The signed buckets one word adds to (a SHA-512 digest holds sixteen 32-bit values). */
function featuresOf(word: string): { bucket: number; sign: number }[] {
  const digest = createHash("sha512").update(word).digest();
  return Array.from({ length: BUCKETS_PER_WORD }, (_, index) => {
    const value = digest.readUInt32BE(index * 4);
    return { bucket: (value >>> 1) % EMBEDDING_DIMENSIONS, sign: value % 2 === 0 ? 1 : -1 };
  });
}

function embedOne(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    for (const { bucket, sign } of featuresOf(word)) {
      vector[bucket] = (vector[bucket] ?? 0) + sign;
    }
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
