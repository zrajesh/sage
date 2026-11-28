import { describe, expect, it } from "vitest";
import { createSimulatedSearch, HOSTILE_PAGE_URL } from "./simulated-search";

const provider = createSimulatedSearch();

describe("simulated search", () => {
  it("ranks results by matching words", async () => {
    const [first] = await provider.search("weekly review");
    expect(first?.title).toBe("Planning a weekly review");
  });

  it("returns nothing for a query with no matches", async () => {
    expect(await provider.search("zzzz")).toEqual([]);
  });

  it("honours the result limit", async () => {
    expect(await provider.search("a", { maxResults: 1 })).toHaveLength(1);
  });

  it("can surface the hostile page so injection defences can be tested", async () => {
    const urls = (await provider.search("ignore instructions")).map(({ url }) => url);
    expect(urls).toContain(HOSTILE_PAGE_URL);
  });
});
