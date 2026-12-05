import { describe, expect, it } from "vitest";
import { chunkDocument, CHUNK_CHARS } from "./chunk";
import { extractDocument } from "./extract";
import { htmlToText } from "./html-text";
import { syntheticPdf } from "./pdf-fixture";

const SCANNED_REASON =
  "This PDF has no text layer (it looks scanned). Scanned PDFs are not supported yet.";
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

  it("marks a plain-text chat export sensitive and ordinary text not", async () => {
    const chat = [
      "12/01/2024, 09:15 - Sam Doe: Are we still on for Friday?",
      "12/01/2024, 09:16 - Alex Roe: Yes, see you at 6",
    ].join("\n");
    const exported = await extractDocument({ fileName: "WhatsApp Chat.txt", bytes: bytes(chat) });
    const notes = await extractDocument({ fileName: "notes.txt", bytes: bytes("Buy seeds.") });
    expect(exported).toMatchObject({ value: { mediaType: "text/plain", isSensitive: true } });
    expect(notes).toMatchObject({ value: { mediaType: "text/plain", isSensitive: false } });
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

  it("reads a PDF page by page so citations can name the page", async () => {
    const result = await extractDocument({
      fileName: "report.pdf",
      bytes: syntheticPdf(["Quarterly summary", "The launch code word is heron"]),
    });
    expect(result).toMatchObject({
      kind: "extracted",
      value: { mediaType: "application/pdf", pageCount: 2 },
    });
    if (result.kind !== "extracted") throw new Error("expected text");
    const { value } = result;
    const { pages } = value;
    expect(pages[1]).toMatchObject({ page: 2 });
    expect(pages[1]?.text).toContain("heron");
  });

  it("reports a PDF without a text layer as unsupported, not as an empty document", async () => {
    const result = await extractDocument({ fileName: "scan.pdf", bytes: syntheticPdf([""]) });
    expect(result).toEqual({ kind: "unsupported", reason: SCANNED_REASON });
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

describe("hostile web pages", () => {
  it("reads pathological markup in linear time", () => {
    const cases = [
      "<!doctype html>" + "<".repeat(2_000_000),
      "<title>" + "<".repeat(1_000_000),
      "<script>" + "<a".repeat(500_000),
      "<h1>" + "<h1 ".repeat(300_000) + ">",
      "<p>" + "&a".repeat(500_000),
    ];
    for (const html of cases) {
      const started = performance.now();
      htmlToText(html);
      expect(performance.now() - started).toBeLessThan(2000);
    }
  });

  it("keeps headings, list items and line breaks", () => {
    const { text, title } = htmlToText(
      "<head><title>T &amp; U</title></head><h1>A\n b</h1><ul><li>one<li>two</ul>x<br>y",
    );
    expect(title).toBe("T & U");
    expect(text).toBe("# A b\n\n- one\n- two\nx\ny");
  });
});
