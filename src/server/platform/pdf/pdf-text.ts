/**
 * PDF text reading in an isolated worker thread. Public: readPdfPages, type PdfPages.
 * A hostile PDF (a decompression bomb or a parser trap) can only exhaust the worker: the worker
 * has its own heap limit and is terminated when the time limit passes, so the work really stops
 * and the server keeps answering other requests. The document is always destroyed after reading.
 */
import { Worker } from "node:worker_threads";

export type PdfPages =
  { kind: "pages"; pages: string[] } | { kind: "too_many_pages" } | { kind: "unreadable" };

const HEAP_LIMIT_MB = 256;

// Plain JavaScript run by the worker; unpdf is loaded from the app's own dependencies.
const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const { bytes, maxPages } = workerData;
import("unpdf")
  .then(async ({ getDocumentProxy, extractText }) => {
    const pdf = await getDocumentProxy(bytes, { isEvalSupported: false, verbosity: 0 });
    try {
      if (pdf.numPages > maxPages) {
        parentPort.postMessage({ kind: "too_many_pages" });
        return;
      }
      const { text } = await extractText(pdf, { mergePages: false });
      parentPort.postMessage({ kind: "pages", pages: text });
    } finally {
      await pdf.destroy();
    }
  })
  .catch(() => parentPort.postMessage({ kind: "unreadable" }));
`;

function isPdfPages(value: unknown): value is PdfPages {
  if (typeof value !== "object" || value === null || !("kind" in value)) return false;
  const { kind } = value;
  if (kind !== "pages") return kind === "too_many_pages" || kind === "unreadable";
  return (
    "pages" in value &&
    Array.isArray(value.pages) &&
    value.pages.every((page) => typeof page === "string")
  );
}

export function readPdfPages(
  bytes: Uint8Array,
  limits: { maxPages: number; timeoutMs: number },
): Promise<PdfPages> {
  const { maxPages, timeoutMs } = limits;
  return new Promise((resolve) => {
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { bytes: new Uint8Array(bytes), maxPages },
      resourceLimits: { maxOldGenerationSizeMb: HEAP_LIMIT_MB },
    });
    let isSettled = false;
    const settle = (result: PdfPages) => {
      if (isSettled) return;
      isSettled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(result);
    };
    const timer = setTimeout(() => {
      settle({ kind: "unreadable" });
    }, timeoutMs);
    worker.on("message", (message: unknown) => {
      settle(isPdfPages(message) ? message : { kind: "unreadable" });
    });
    worker.on("error", () => {
      settle({ kind: "unreadable" });
    });
    worker.on("exit", () => {
      settle({ kind: "unreadable" });
    });
  });
}
