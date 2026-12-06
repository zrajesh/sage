import { describe, expect, it } from "vitest";
import { reportFileName, reportMarkdown } from "./report-markdown";

const sources = [
  {
    id: "R1",
    url: "https://a.example.test/releases",
    title: "Release notes",
    accessedAt: "2026-12-06T09:00:00.000Z",
    publishedAt: "2026-03-02",
  },
  {
    id: "R2",
    url: "https://b.example.test/releases",
    title: "Team blog",
    accessedAt: "2026-12-06T09:01:00.000Z",
  },
];
const facts = [
  { id: "F1", sourceId: "R1", statement: "Thursdays", quote: "Releases go out on Thursdays" },
  { id: "F2", sourceId: "R2", statement: "Fridays", quote: "Our releases go\nout on Fridays" },
];
const report = {
  objective: "Find the release day",
  summary: "# Sources disagree.",
  findings: [{ text: "A says Thursday", factIds: ["F1"] }],
  interpretation: [{ text: "The blog may be older", factIds: [] }],
  disagreements: [{ text: "Thursday or Friday", factIds: ["F2", "F1"] }],
  gaps: ["Who decides the day"],
};

describe("reportMarkdown", () => {
  const text = reportMarkdown({ topic: "Release day", report, sources, facts });

  it("keeps findings, interpretation, disagreements and gaps apart, each citing sources", () => {
    expect(text).toContain("# Research: Release day");
    expect(text).toContain("## Findings\n\n- A says Thursday [R1]");
    expect(text).toContain("## Interpretation\n\n- The blog may be older\n");
    expect(text).toContain("## Disagreements\n\n- Thursday or Friday [R1, R2]");
    expect(text).toContain("## Gaps\n\n- Who decides the day");
  });

  it("lists every source with access and publication dates and its quotes", () => {
    expect(text).toContain(
      "- R1: Release notes, https://a.example.test/releases, accessed 2026-12-06, published 2026-03-02",
    );
    expect(text).toContain("accessed 2026-12-06, publication date not stated");
    expect(text).toContain("  - F2: “Our releases go out on Fridays”");
  });

  it("never lets model or page text start a heading of its own", () => {
    expect(text).toContain("## Summary\n\nSources disagree.");
    expect(text.split("\n").filter((line) => line.startsWith("#"))).toHaveLength(7);
  });

  it("names the file after the topic", () => {
    expect(reportFileName("Spaced repetition: what works?")).toBe(
      "research-spaced-repetition-what-works.md",
    );
    expect(reportFileName("???")).toBe("research-report.md");
  });
});
