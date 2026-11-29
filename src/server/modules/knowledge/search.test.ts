import { describe, expect, it } from "vitest";
import { passageTerms, snippetOf } from "./search";

describe("passageTerms", () => {
  it("keeps words only, lower-cased and deduplicated", () => {
    expect(passageTerms("Pump & pump | schedule:* (x)")).toEqual(["pump", "schedule"]);
  });
});

describe("snippetOf", () => {
  it("drops Markdown heading marks", () => {
    expect(snippetOf("## Watering\n\nThe valve opens.", ["valve"])).toBe(
      "Watering The valve opens.",
    );
  });

  it("keeps short passages whole", () => {
    expect(snippetOf("Short  text\nhere", ["text"])).toBe("Short text here");
  });

  it("centres a long passage on the first match and marks the cuts", () => {
    const filler = "word ".repeat(120);
    const snippet = snippetOf(`${filler}the heron lands ${filler}`, ["heron"]);
    expect(snippet).toContain("heron");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet.length).toBeLessThanOrEqual(282);
  });
});
