import { describe, expect, it } from "vitest";
import { chunkDocument, CHUNK_CHARS } from "./chunk";
import { extractDocument } from "./extract";
import { htmlToText } from "./html-text";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("extracting documents", () => {
  it("reads Markdown and takes its first heading as the title", async () => {
    const result = await extractDocument({
      fileName: "notes.md",
      bytes: bytes("# Atlas plan\n\nShip in March."),
    });
    expect(result).toMatchObject({
      kind: "extracted",
      value: { mediaType: "text/markdown", title: "Atlas plan" },
    });
  });

  it("reads web pages as text and drops scripts, styles and comments", async () => {
    const page = `<!doctype html><html><head><title>Guide &amp; notes</title>
      <script>alert(1)</script><style>p{}</style></head>
      <body><h2>Setup</h2><p>Run the &lt;tool&gt; once.</p><!-- hidden --></body></html>`;
    const result = await extractDocument({
      fileName: "x",
      bytes: bytes(page),
      declaredType: "text/html",
    });
    if (result.kind !== "extracted") throw new Error("expected text");
    const { value } = result;
    const { title, pages } = value;
    expect(title).toBe("Guide & notes");
    expect(pages[0]?.text).toBe("## Setup\n\nRun the <tool> once.");
  });

  it.each([
    ["program.exe", "MZ binary"],
    ["fake.pdf", "not really a pdf"],
    ["image.png", "\u0089PNG"],
    ["binary.txt", "a\u0000b"],
    ["empty.md", "   \n  "],
  ])("reports %s as unsupported instead of indexing it", async (fileName, text) => {
    const result = await extractDocument({ fileName, bytes: bytes(text) });
    expect(result.kind).toBe("unsupported");
  });

  it("reports a damaged PDF as unsupported", async () => {
    const result = await extractDocument({ fileName: "a.pdf", bytes: bytes("%PDF-1.7 garbage") });
    expect(result).toMatchObject({ kind: "unsupported" });
  });
});

describe("html to text", () => {
  it("returns no title when the page has none", () => {
    expect(htmlToText("<p>Hello</p>")).toEqual({ text: "Hello", title: undefined });
  });
});

describe("chunking", () => {
  it("keeps headings and pages with each passage", () => {
    const chunks = chunkDocument([
      { page: 1, text: "# Intro\n\nFirst paragraph." },
      { page: 2, text: "## Details\n\nThe launch code word is heron." },
    ]);
    expect(chunks.map(({ page, heading }) => [page, heading])).toEqual([
      [1, "Intro"],
      [2, "Details"],
    ]);
    expect(chunks[1]?.content).toContain("heron");
    expect(chunks.map(({ position }) => position)).toEqual([0, 1]);
  });

  it("splits long text into bounded, overlapping passages", () => {
    const sentence = "The quick brown fox jumps over the lazy dog. ";
    const chunks = chunkDocument([{ page: null, text: sentence.repeat(200) }]);
    expect(chunks.length).toBeGreaterThan(5);
    for (const { content } of chunks) {
      expect(content.length).toBeLessThanOrEqual(CHUNK_CHARS);
    }
    const [first, second] = chunks;
    // The next passage starts with the end of the previous one, so a fact on the boundary survives.
    expect(first?.content).toContain(second?.content.slice(0, 40) ?? "missing");
    expect(chunkDocument([{ page: null, text: "" }])).toEqual([]);
  });
});
