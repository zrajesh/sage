/**
 * The finished research report as a Markdown document for Knowledge (RSH-4, RSH-5; design 04
 * sections 12 and 13). Responsibility: lay the report out with findings (what sources say) apart
 * from interpretation, disagreements and gaps, every claim citing its sources, and a Sources section
 * listing each source with its access and publication dates and the quotes taken from it.
 * Public: reportMarkdown(input), reportFileName(topic).
 * Rules: page-derived text is folded onto one line, so it can never start a heading or a block of
 * its own; Knowledge shows document text as text only (passage-text.tsx), never as HTML or links.
 */
import type { Claim, Fact, Report, Source } from "./state";

/** One line of text that cannot read as a heading. */
function plain(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^#+\s*/, "");
}

const day = (iso: string) => iso.slice(0, 10);

/** "[R1, R2]": the sources behind the cited facts, in source order. */
function citation(factIds: readonly string[], facts: ReadonlyMap<string, Fact>): string {
  const sources = [...new Set(factIds.flatMap((id) => facts.get(id)?.sourceId ?? []))].sort(
    (first, second) => Number(first.slice(1)) - Number(second.slice(1)),
  );
  return sources.length === 0 ? "" : ` [${sources.join(", ")}]`;
}

function section(
  heading: string,
  claims: readonly Claim[],
  { facts, empty }: { facts: ReadonlyMap<string, Fact>; empty: string },
): string[] {
  const lines = claims.map(({ text, factIds }) => `- ${plain(text)}${citation(factIds, facts)}`);
  return [`## ${heading}`, "", ...(lines.length > 0 ? lines : [empty]), ""];
}

function sourceLines(source: Source, quotes: readonly Fact[]): string[] {
  const { id, title, url, accessedAt, publishedAt } = source;
  const dates = [
    `accessed ${day(accessedAt)}`,
    publishedAt === undefined ? "publication date not stated" : `published ${publishedAt}`,
  ];
  return [
    `- ${id}: ${plain(title)}, ${plain(url)}, ${dates.join(", ")}`,
    ...quotes.map(({ id: factId, quote }) => `  - ${factId}: “${plain(quote)}”`),
  ];
}

export function reportMarkdown(input: {
  topic: string;
  report: Report;
  sources: readonly Source[];
  facts: readonly Fact[];
}): string {
  const { topic, report, sources, facts } = input;
  const { objective, summary, findings, interpretation, disagreements, gaps } = report;
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const options = { facts: byId };
  return [
    `# Research: ${plain(topic)}`,
    "",
    `Objective: ${plain(objective)}`,
    "",
    "## Summary",
    "",
    plain(summary),
    "",
    ...section("Findings", findings, { ...options, empty: "No finding had a supporting source." }),
    ...section("Interpretation", interpretation, { ...options, empty: "None." }),
    ...section("Disagreements", disagreements, { ...options, empty: "The sources agree." }),
    "## Gaps",
    "",
    ...(gaps.length > 0 ? gaps.map((gap) => `- ${plain(gap)}`) : ["None found."]),
    "",
    "## Sources",
    "",
    ...sources.flatMap((source) =>
      sourceLines(
        source,
        facts.filter(({ sourceId }) => sourceId === source.id),
      ),
    ),
    "",
  ].join("\n");
}

/** A file name for the saved report, from its topic. */
export function reportFileName(topic: string): string {
  const slug = topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `research-${slug || "report"}.md`;
}
