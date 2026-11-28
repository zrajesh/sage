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

  it("returns a zero vector for text with no words", async () => {
    const [vector = []] = await provider.embed(["!!!"]);
    expect(vector.every((value) => value === 0)).toBe(true);
  });
});
