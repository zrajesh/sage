import { describe, expect, it } from "vitest";
import { syntheticPdf } from "@/server/modules/knowledge/pdf-fixture";
import { readPdfPages } from "./pdf-text";

const limits = { maxPages: 10, timeoutMs: 10_000 };

describe("reading PDFs in a worker", () => {
  it("returns the text of each page", async () => {
    const result = await readPdfPages(syntheticPdf(["First page", "Second page"]), limits);
    expect(result).toEqual({ kind: "pages", pages: ["First page", "Second page"] });
  });

  it("refuses documents over the page limit", async () => {
    const result = await readPdfPages(syntheticPdf(["a", "b", "c"]), { ...limits, maxPages: 2 });
    expect(result).toEqual({ kind: "too_many_pages" });
  });

  it("reports damaged files and stops work that runs past the time limit", async () => {
    expect(await readPdfPages(new TextEncoder().encode("%PDF-1.4 junk"), limits)).toEqual({
      kind: "unreadable",
    });
    const started = performance.now();
    const slow = await readPdfPages(syntheticPdf(["a"]), { ...limits, timeoutMs: 1 });
    expect(slow).toEqual({ kind: "unreadable" });
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
