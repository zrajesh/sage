/**
 * Note files (ONB-2). Responsibility: read the text of an uploaded Markdown, text or PDF file.
 * Public: readNoteText. Only the text is used; the file is never stored or executed.
 */
import { extractText, getDocumentProxy } from "unpdf";
import { MAX_NOTE_BYTES } from "@/contracts/onboarding";
import { errors } from "@/server/platform/http/api-error";

const TEXT_EXTENSIONS = [".md", ".markdown", ".txt"];
const PDF_MAGIC = "%PDF-";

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
  try {
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  } catch {
    throw errors.invalidInput("That PDF could not be read.");
  }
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
