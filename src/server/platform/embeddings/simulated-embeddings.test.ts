import { describe, expect, it } from "vitest";
import {
  cosineSimilarity,
  createSimulatedEmbeddings,
  EMBEDDING_DIMENSIONS,
} from "./simulated-embeddings";

const provider = createSimulatedEmbeddings();

describe("simulated embeddings", () => {
  it("returns unit vectors of the production dimension", async () => {
    const [vector = []] = await provider.embed(["prefer morning meetings"]);
    expect(vector).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(cosineSimilarity(vector, vector)).toBeCloseTo(1, 6);
  });

  it("is deterministic", async () => {
    const [first] = await provider.embed(["same text"]);
    const [second] = await provider.embed(["same text"]);
    expect(first).toEqual(second);
  });

  it("places texts that share words closer than unrelated texts", async () => {
    const [query = [], related = [], unrelated = []] = await provider.embed([
      "weekly planning meeting notes",
      "notes from the weekly planning meeting",
      "banana smoothie recipe",
    ]);
    expect(cosineSimilarity(query, related)).toBeGreaterThan(cosineSimilarity(query, unrelated));
  });

  it("keeps a word that is absent from short texts below the search floor", async () => {
    const texts = Array.from({ length: 300 }, (_, index) => `The kiln ${index} fires on Mondays.`);
    const [query = [], ...others] = await provider.embed(["quasar17959808155"].concat(texts));
    const best = Math.max(...others.map((other) => cosineSimilarity(query, other)));
    expect(best).toBeLessThan(0.25);
  });

  it("keeps unknown one-word queries below the search floor against one- and two-word texts", async () => {
    const queries = Array.from(
      { length: 200 },
      (_, index) => `quasar${1797000000000 + index * 7919}`,
    );
    const texts = Array.from({ length: 300 }, (_, index) =>
      index % 2 === 0 ? `Draft${index}` : `Memo${index} note`,
    );
    const vectors = await provider.embed(queries.concat(texts));
    const queryVectors = vectors.slice(0, queries.length);
    const textVectors = vectors.slice(queries.length);
    const best = Math.max(
      ...queryVectors.flatMap((query) => textVectors.map((text) => cosineSimilarity(query, text))),
    );
    expect(best).toBeLessThan(0.25);
  });

  it("returns a zero vector for text with no words", async () => {
    const [vector = []] = await provider.embed(["!!!"]);
    expect(vector.every((value) => value === 0)).toBe(true);
  });
});
