import { describe, expect, it } from "vitest";
import { chunkDocument } from "./chunk";
import { readingPassages } from "./reading";

const ids = (count: number) =>
  Array.from(
    { length: count },
    (_, index) => `00000000-0000-7000-8000-${String(index).padStart(12, "0")}`,
  );

describe("readingPassages", () => {
  it("removes the overlap chunking adds, so the text reads once", () => {
    const paragraphs = Array.from({ length: 12 }, (_, index) =>
      `Paragraph ${index} talks about orchard rows and pumps in some detail here.`.repeat(3),
    );
    const chunks = chunkDocument([{ page: null, text: paragraphs.join("\n\n") }]);
    expect(chunks.length).toBeGreaterThan(1);
    const chunkIds = ids(chunks.length);
    const stored = chunks.map(({ content, page, heading }, index) => ({
      chunkId: chunkIds[index] ?? "",
      page,
      heading,
      content,
    }));
    const joined = readingPassages(stored)
      .map(({ text }) => text)
      .join("\n\n");
    expect(joined).toBe(paragraphs.join("\n\n"));
  });

  it("keeps text that only looks alike and never cuts across pages", () => {
    const [first = "", second = ""] = ids(2);
    const passages = readingPassages([
      { chunkId: first, page: 1, heading: null, content: "The end of page one repeats." },
      {
        chunkId: second,
        page: 2,
        heading: null,
        content: "The end of page one repeats. Then more.",
      },
    ]);
    expect(passages[1]?.text).toBe("The end of page one repeats. Then more.");
  });
});
