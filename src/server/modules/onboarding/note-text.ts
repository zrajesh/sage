/**
 * Note files (ONB-2). Responsibility: read the text of an uploaded Markdown, text or PDF file.
 * Public: readNoteText. Only the text is used; the file is never stored or executed.
 */
import { MAX_NOTE_BYTES } from "@/contracts/onboarding";
import { errors } from "@/server/platform/http/api-error";
import { readPdfPages } from "@/server/platform/pdf/pdf-text";

const TEXT_EXTENSIONS = [".md", ".markdown", ".txt"];
const PDF_MAGIC = "%PDF-";
const MAX_NOTE_PAGES = 200;
const PARSE_TIMEOUT_MS = 15_000;

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

function decodeText(bytes: Uint8Array): string {
  if (bytes.includes(0)) {
    throw errors.invalidInput("That file is not a text file.");
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

async function decodePdf(bytes: Uint8Array): Promise<string> {
  const result = await readPdfPages(bytes, {
    maxPages: MAX_NOTE_PAGES,
    timeoutMs: PARSE_TIMEOUT_MS,
  });
  if (result.kind === "pages") {
    const { pages } = result;
    return pages.join("\n");
  }
  throw errors.invalidInput(
    result.kind === "too_many_pages"
      ? `PDF notes over ${MAX_NOTE_PAGES} pages cannot be imported.`
      : "That PDF could not be read.",
  );
}

export async function readNoteText(file: { name: string; bytes: Uint8Array }): Promise<string> {
  const { name, bytes } = file;
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_NOTE_BYTES) {
    throw errors.invalidInput("That file is empty or larger than 2 MB.");
  }
  const extension = extensionOf(name);
  const head = new TextDecoder().decode(bytes.slice(0, PDF_MAGIC.length));
  if (extension === ".pdf" && head === PDF_MAGIC) {
    return await decodePdf(bytes);
  }
  if (TEXT_EXTENSIONS.includes(extension)) {
    return decodeText(bytes);
  }
  throw errors.invalidInput("Only Markdown, text and PDF files can be imported.");
}
