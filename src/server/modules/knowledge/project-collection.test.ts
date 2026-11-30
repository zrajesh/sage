import { describe, expect, it } from "vitest";
import { MAX_COLLECTION_NAME } from "@/contracts/knowledge";
import { collectionNames } from "./project-collection";

describe("project collection names", () => {
  it("tries the project's name first, then marked alternatives", () => {
    expect(collectionNames("Website")).toEqual([
      "Website",
      "Website (project)",
      "Website (project 2)",
      "Website (project 3)",
      "Website (project 4)",
    ]);
  });

  it("keeps every name within the collection limit, suffix included", () => {
    const names = collectionNames("x".repeat(200));
    for (const name of names) expect(name.length).toBeLessThanOrEqual(MAX_COLLECTION_NAME);
    expect(names[1]?.endsWith(" (project)")).toBe(true);
  });
});
