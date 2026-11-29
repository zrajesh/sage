/**
 * Chunking (KB-5, KB-6). Responsibility: split extracted text into passages small enough to embed
 * and cite, each knowing its page and nearest heading, so a citation can open the right place.
 * Public: chunkDocument, type Chunk. Paragraphs are kept whole when they fit; long ones are split
 * at sentence ends, then hard. Consecutive passages overlap slightly so a fact on a boundary is
 * still found.
 */
import type { ExtractedPage } from "./extract";

export const CHUNK_CHARS = 1200;
const OVERLAP_CHARS = 150;
/** Longer documents keep only their first passages; the owner is told (see ingest). */
export const MAX_CHUNKS = 2000;
const HEADING = /^(#{1,6})\s+(.+)$/;

export type Chunk = {
  position: number;
  content: string;
  page: number | null;
  heading: string | null;
};

/** Splits text longer than the chunk size at sentence ends where possible. */
function pieces(paragraph: string): string[] {
  if (paragraph.length <= CHUNK_CHARS) {
    return [paragraph];
  }
  const sentences = paragraph.match(/[^.!?]+(?:[.!?]+|$)\s*/g) ?? [paragraph];
  const out: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (current.length + sentence.length > CHUNK_CHARS && current !== "") {
      out.push(current.trim());
      current = "";
    }
    current += sentence;
    while (current.length > CHUNK_CHARS) {
      out.push(current.slice(0, CHUNK_CHARS));
      current = current.slice(CHUNK_CHARS);
    }
  }
  if (current.trim() !== "") {
    out.push(current.trim());
  }
  return out;
}

function tail(text: string): string {
  if (text.length <= OVERLAP_CHARS) {
    return text;
  }
  const cut = text.slice(-OVERLAP_CHARS);
  const space = cut.indexOf(" ");
  return space < 0 ? cut : cut.slice(space + 1);
}

type Builder = { chunks: Chunk[]; buffer: string; heading: string | null; page: number | null };

function flush(state: Builder): void {
  const { buffer, chunks, heading, page } = state;
  const content = buffer.trim();
  if (content !== "" && chunks.length < MAX_CHUNKS) {
    chunks.push({ position: chunks.length, content, page, heading });
  }
  state.buffer = "";
}

function add(state: Builder, paragraph: string): void {
  for (const piece of pieces(paragraph)) {
    if (state.buffer !== "" && state.buffer.length + piece.length + 2 > CHUNK_CHARS) {
      const overlap = tail(state.buffer);
      flush(state);
      state.buffer = overlap.length + piece.length + 2 <= CHUNK_CHARS ? `${overlap}\n\n` : "";
    }
    state.buffer += `${piece}\n\n`;
  }
}

export function chunkDocument(pages: readonly ExtractedPage[]): Chunk[] {
  const state: Builder = { chunks: [], buffer: "", heading: null, page: null };
  for (const { page, text } of pages) {
    flush(state);
    state.page = page;
    const paragraphs = text.replace(/\r\n?/g, "\n").split(/\n\s*\n/);
    for (const raw of paragraphs) {
      const paragraph = raw.trim();
      if (paragraph === "") {
        continue;
      }
      const heading = HEADING.exec(paragraph)?.[2];
      if (heading !== undefined && !paragraph.includes("\n")) {
        flush(state);
        state.heading = heading.trim().slice(0, 200);
      }
      add(state, paragraph);
    }
  }
  flush(state);
  return state.chunks;
}
