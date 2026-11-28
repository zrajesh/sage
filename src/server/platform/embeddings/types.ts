/** Embedding provider contract. Vectors are search aids, never the authoritative record. */
export type EmbeddingProvider = {
  readonly id: string;
  /** Fixed output size; the database column must match it. */
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
};
