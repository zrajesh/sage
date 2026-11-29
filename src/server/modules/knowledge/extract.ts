/**
 * Document extraction (KB-1). Responsibility: decide what a file is from its content and read its
 * text, page by page for PDFs. Public: extractDocument, type Extracted, type Extraction.
 * The type is checked by content, not trusted from the name or the server's header (security
 * section 9). Scanned image-only PDFs are reported as unsupported, never indexed as empty.
 * Parsing runs under page and time limits. Nothing in the file is executed or followed.
 */
import { extractText, getDocumentProxy } from "unpdf";
import { htmlToText } from "./html-text";

const MAX_PDF_PAGES = 500;
const PARSE_TIMEOUT_MS = 20_000;
const PDF_MAGIC = "%PDF-";
const MARKDOWN_EXTENSIONS = [".md", ".markdown"];
const ALLOWED_EXTENSIONS = [".pdf", ".txt", ".html", ".htm", ...MARKDOWN_EXTENSIONS];
const WRONG_TYPE = "Only PDF, Markdown, text and web pages are supported.";

export type MediaType = "text/markdown" | "text/plain" | "application/pdf" | "text/html";

export type ExtractedPage = { page: number | null; text: string };

export type Extracted = {
  mediaType: MediaType;
  pages: ExtractedPage[];
  pageCount: number | null;
  /** A title found inside the document (HTML title, first Markdown heading), if any. */
  title: string | undefined;
};

export type Extraction =
  { kind: "extracted"; value: Extracted } | { kind: "unsupported"; reason: string };

const unsupported = (reason: string): Extraction => ({ kind: "unsupported", reason });

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

function looksLikeHtml(text: string): boolean {
  return /^\s*(<!doctype html|<html[\s>])/i.test(text.slice(0, 512));
}

function firstHeading(text: string): string | undefined {
  return /^#{1,3}\s+(.+)$/m.exec(text)?.[1]?.trim().slice(0, 200);
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("parse timeout"));
    }, PARSE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function extractPdf(bytes: Uint8Array): Promise<Extraction> {
  let pages: string[];
  try {
    const pdf = await withTimeout(getDocumentProxy(new Uint8Array(bytes)));
    if (pdf.numPages > MAX_PDF_PAGES) {
      return unsupported(`PDFs over ${MAX_PDF_PAGES} pages are not supported.`);
    }
    ({ text: pages } = await withTimeout(extractText(pdf, { mergePages: false })));
  } catch {
    return unsupported("This PDF could not be read. It may be damaged or protected.");
  }
  if (pages.every((text) => text.trim() === "")) {
    return unsupported(
      "This PDF has no text layer (it looks scanned). Scanned PDFs are not supported yet.",
    );
  }
  return {
    kind: "extracted",
    value: {
      mediaType: "application/pdf",
      pages: pages.map((text, index) => ({ page: index + 1, text })),
      pageCount: pages.length,
      title: undefined,
    },
  };
}

function decodeUtf8(bytes: Uint8Array): string | undefined {
  if (bytes.includes(0)) {
    return undefined;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

function textDocument(mediaType: MediaType, text: string, title?: string): Extraction {
  if (text.trim() === "") {
    return unsupported("This file has no readable text.");
  }
  const found = title ?? (mediaType === "text/markdown" ? firstHeading(text) : undefined);
  return {
    kind: "extracted",
    value: { mediaType, pages: [{ page: null, text }], pageCount: null, title: found },
  };
}

/**
 * Reads a document. `declaredType` is the type a web server claimed; it only chooses between
 * text formats, never makes binary content acceptable.
 */
export async function extractDocument(input: {
  fileName: string;
  bytes: Uint8Array;
  declaredType?: string | undefined;
}): Promise<Extraction> {
  const { fileName, bytes, declaredType = "" } = input;
  const extension = extensionOf(fileName);
  if (declaredType === "" && !ALLOWED_EXTENSIONS.includes(extension)) {
    return unsupported(WRONG_TYPE);
  }
  const head = new TextDecoder().decode(bytes.slice(0, PDF_MAGIC.length));
  if (head === PDF_MAGIC) {
    return await extractPdf(bytes);
  }
  const text = decodeUtf8(bytes);
  if (text === undefined || extension === ".pdf") {
    return unsupported(WRONG_TYPE);
  }
  if (declaredType === "text/html" || looksLikeHtml(text)) {
    const { text: body, title } = htmlToText(text);
    return textDocument("text/html", body, title);
  }
  const isMarkdown = MARKDOWN_EXTENSIONS.includes(extension) || declaredType === "text/markdown";
  return textDocument(isMarkdown ? "text/markdown" : "text/plain", text);
}
