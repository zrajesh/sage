/**
 * HTML to plain text for web pages (KB-1). Public: htmlToText.
 * Scripts, styles, templates and comments are dropped whole; headings become Markdown headings
 * so chunking can keep them; every other tag is removed. The output is data, never markup that is
 * rendered again, so this is a reader, not a sanitizer.
 *
 * The reader is a single forward pass (every search starts after the previous one), so hostile
 * input such as millions of "<" characters takes linear time instead of blocking the server.
 */
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
const RAW_TEXT = new Set(["script", "style", "noscript", "template", "svg", "head", "title"]);
const LINE_BREAKS = new Set(["br"]);
const BLOCK_ENDS = new Set([
  "p",
  "div",
  "li",
  "ul",
  "ol",
  "tr",
  "section",
  "article",
  "blockquote",
]);
const TITLE_LIMIT = 200;

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,8}|#\d{1,8}|[a-z]{1,32});/gi, (whole, name: string) => {
    if (name.startsWith("#")) {
      const isHex = name[1]?.toLowerCase() === "x";
      const code = Number.parseInt(name.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

type Tag = { name: string; isClosing: boolean; isSelfClosing: boolean; end: number };

/** The tag starting at `start` ("<" at that index), or undefined when "<" is plain text. */
function readTag(html: string, start: number): Tag | "unterminated" | undefined {
  const isClosing = html[start + 1] === "/";
  const nameStart = start + (isClosing ? 2 : 1);
  const match = /^[a-z][a-z0-9-]{0,31}/i.exec(html.slice(nameStart, nameStart + 32));
  if (match === null) return undefined;
  const end = html.indexOf(">", nameStart);
  if (end === -1) return "unterminated";
  return {
    name: match[0].toLowerCase(),
    isClosing,
    isSelfClosing: html[end - 1] === "/",
    end,
  };
}

type Reader = {
  html: string;
  lower: string;
  out: string[];
  title: string | undefined;
  headingLevel: number;
};

function emitText(reader: Reader, text: string): void {
  const { out, headingLevel } = reader;
  const decoded = decodeEntities(text);
  out.push(headingLevel > 0 ? decoded.replace(/\s+/g, " ") : decoded);
}

/** Skips a raw-text element (script, style, ...) and returns the index after its end tag. */
function skipRawText(reader: Reader, tag: Tag): number {
  const { html, lower, title } = reader;
  const { name, end } = tag;
  const close = lower.indexOf(`</${name}`, end + 1);
  const innerEnd = close === -1 ? html.length : close;
  if (name === "title" && title === undefined) {
    const inner = html.slice(end + 1, Math.min(innerEnd, end + 1 + TITLE_LIMIT * 4));
    reader.title =
      decodeEntities(inner).replace(/\s+/g, " ").trim().slice(0, TITLE_LIMIT) || undefined;
  }
  if (name === "head") {
    // The title lives in the head, so read it before the head is dropped.
    const titleAt = lower.indexOf("<title", end + 1);
    if (titleAt !== -1 && titleAt < innerEnd) {
      const titleTag = readTag(html, titleAt);
      if (typeof titleTag === "object") skipRawText(reader, titleTag);
    }
  }
  if (close === -1) return html.length;
  const closeEnd = html.indexOf(">", close);
  return closeEnd === -1 ? html.length : closeEnd + 1;
}

function emitTag(reader: Reader, tag: Tag): void {
  const { name, isClosing } = tag;
  const { out, headingLevel } = reader;
  const heading = /^h([1-6])$/.exec(name);
  if (heading !== null) {
    const level = Number(heading[1]);
    if (isClosing) {
      if (headingLevel > 0) out.push("\n\n");
      reader.headingLevel = 0;
    } else {
      out.push(`\n\n${"#".repeat(level)} `);
      reader.headingLevel = level;
    }
    return;
  }
  if (LINE_BREAKS.has(name) || (isClosing && BLOCK_ENDS.has(name))) out.push("\n");
  else if (!isClosing && name === "li") out.push("\n- ");
}

function read(html: string): Reader {
  const reader: Reader = {
    html,
    lower: html.toLowerCase(),
    out: [],
    title: undefined,
    headingLevel: 0,
  };
  let index = 0;
  let textStart = 0;
  while (index < html.length) {
    const open = html.indexOf("<", index);
    if (open === -1) break;
    if (html.startsWith("<!--", open)) {
      emitText(reader, html.slice(textStart, open));
      const close = html.indexOf("-->", open + 4);
      index = close === -1 ? html.length : close + 3;
      textStart = index;
      reader.out.push(" ");
      continue;
    }
    if (html[open + 1] === "!" || html[open + 1] === "?") {
      // Doctype and processing instructions.
      emitText(reader, html.slice(textStart, open));
      const close = html.indexOf(">", open);
      index = close === -1 ? html.length : close + 1;
      textStart = index;
      continue;
    }
    const tag = readTag(html, open);
    if (tag === "unterminated") {
      // No ">" anywhere after this point, so nothing after it can be a tag.
      emitText(reader, html.slice(textStart, open));
      index = html.length;
      textStart = index;
      break;
    }
    if (tag === undefined) {
      index = open + 1;
      continue;
    }
    emitText(reader, html.slice(textStart, open));
    const { isClosing, isSelfClosing, name, end } = tag;
    if (!isClosing && !isSelfClosing && RAW_TEXT.has(name)) {
      index = skipRawText(reader, tag);
      reader.out.push(" ");
    } else {
      emitTag(reader, tag);
      index = end + 1;
    }
    textStart = index;
  }
  emitText(reader, html.slice(textStart));
  return reader;
}

export function htmlToText(html: string): { text: string; title: string | undefined } {
  const { out, title } = read(html);
  const plain = out
    .join("")
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v\r]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: plain, title };
}
