/**
 * Safe Markdown for assistant replies. Responsibility: turn text into a small typed tree (never
 * HTML), so rendering cannot inject markup. Supports paragraphs, headings, bullet and numbered lists,
 * fenced code, inline code, bold, italic, http(s) links and citation markers ([1]). A backslash before
 * punctuation makes it literal (CommonMark), so text the server escaped, such as a task title,
 * can never become a link or a mark. Unfinished input (a reply still
 * streaming) renders as what it is so far. Public: parseMarkdown(text), plainText(text), safeHref(url).
 */
export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  | { kind: "link"; text: string; href: string }
  /** A [n] marker; the view links it only when the reply really cites source n. */
  | { kind: "citation"; text: string; number: number };

export type Block =
  | { kind: "paragraph"; inline: Inline[] }
  | { kind: "heading"; inline: Inline[] }
  /** `language` is the fence's first word when it looks like one (```ts), shown as a label. */
  | { kind: "code"; text: string; language?: string }
  | { kind: "list"; isOrdered: boolean; items: Inline[][] };

/** Only web links are allowed; anything else (javascript:, data:) is shown as plain text. */
export function safeHref(candidate: string): string | undefined {
  try {
    const { protocol } = new URL(candidate);
    return protocol === "https:" || protocol === "http:" ? candidate : undefined;
  } catch {
    return undefined;
  }
}

/** The escape comes first, so an escaped "[" or "*" is consumed before it can open anything. */
const INLINE =
  /\\([!-/:-@[-`{-~])|`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\(([^)\s]+)\)|\[(\d{1,2})\]/g;

/** Adds plain text, joined to the text before it so escapes do not split words into pieces. */
function pushText(parts: Inline[], text: string): void {
  const previous = parts.at(-1);
  if (previous?.kind === "text") {
    previous.text += text;
    return;
  }
  parts.push({ kind: "text", text });
}

function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, escaped, code, bold, italic, label, url, cited] = match;
    if (match.index > last) pushText(parts, text.slice(last, match.index));
    last = match.index + whole.length;
    if (escaped !== undefined) pushText(parts, escaped);
    else if (code !== undefined) parts.push({ kind: "code", text: code });
    else if (bold !== undefined) parts.push({ kind: "bold", text: bold });
    else if (italic !== undefined) parts.push({ kind: "italic", text: italic });
    else if (cited !== undefined)
      parts.push({ kind: "citation", text: whole, number: Number(cited) });
    else if (label !== undefined && url !== undefined) {
      const href = safeHref(url);
      parts.push(
        href === undefined ? { kind: "text", text: whole } : { kind: "link", text: label, href },
      );
    }
  }
  if (last < text.length) pushText(parts, text.slice(last));
  return parts;
}

const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^#{1,6}\s+(.*)$/;

type Step = { block: Block | undefined; next: number };

const isFence = (line: string): boolean => line.trimStart().startsWith("```");

const LANGUAGE = /^```\s*([A-Za-z0-9][\w+#.-]{0,19})\s*$/;

function parseFence(lines: string[], start: number): Step {
  const language = LANGUAGE.exec((lines[start] ?? "").trim())?.[1];
  const code: string[] = [];
  let index = start + 1;
  while (index < lines.length && !isFence(lines[index] ?? "")) {
    code.push(lines[index] ?? "");
    index += 1;
  }
  const text = code.join("\n");
  const block: Block =
    language === undefined ? { kind: "code", text } : { kind: "code", text, language };
  return { block, next: index + 1 };
}

function parseList(lines: string[], start: number, pattern: RegExp): Step {
  const items: Inline[][] = [];
  let index = start;
  let match = pattern.exec(lines[index] ?? "");
  while (match?.[1] !== undefined) {
    items.push(parseInline(match[1]));
    index += 1;
    match = pattern.exec(lines[index] ?? "");
  }
  return { block: { kind: "list", isOrdered: pattern === NUMBERED, items }, next: index };
}

function startsBlock(line: string): boolean {
  return isFence(line) || HEADING.test(line) || BULLET.test(line) || NUMBERED.test(line);
}

function parseParagraph(lines: string[], start: number): Step {
  const paragraph: string[] = [];
  let index = start;
  while (index < lines.length && (lines[index] ?? "").trim() !== "") {
    if (index > start && startsBlock(lines[index] ?? "")) break;
    paragraph.push(lines[index] ?? "");
    index += 1;
  }
  return { block: { kind: "paragraph", inline: parseInline(paragraph.join("\n")) }, next: index };
}

function parseBlock(lines: string[], index: number): Step {
  const line = lines[index] ?? "";
  if (isFence(line)) return parseFence(lines, index);
  const heading = HEADING.exec(line)?.[1];
  if (heading !== undefined) {
    return { block: { kind: "heading", inline: parseInline(heading) }, next: index + 1 };
  }
  if (BULLET.test(line)) return parseList(lines, index, BULLET);
  if (NUMBERED.test(line)) return parseList(lines, index, NUMBERED);
  if (line.trim() === "") return { block: undefined, next: index + 1 };
  return parseParagraph(lines, index);
}

export function parseMarkdown(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  let index = 0;
  while (index < lines.length) {
    const { block, next } = parseBlock(lines, index);
    if (block !== undefined) blocks.push(block);
    index = next;
  }
  return blocks;
}

const inlineText = (inline: Inline[]): string => inline.map(({ text }) => text).join("");

type Of<K extends Block["kind"]> = Extract<Block, { kind: K }>;

const codeRuns = ({ text }: Of<"code">): Inline[][] => [[{ kind: "text", text }]];
const listRuns = ({ items }: Of<"list">): Inline[][] => items;
const textRuns = ({ inline }: Of<"paragraph" | "heading">): Inline[][] => [inline];

/** Each block as the inline runs it shows; a code block is one plain run. */
function runsOf(block: Block): Inline[][] {
  switch (block.kind) {
    case "code":
      return codeRuns(block);
    case "list":
      return listRuns(block);
    case "paragraph":
    case "heading":
      return textRuns(block);
    default: {
      const unknown: never = block;
      return unknown;
    }
  }
}

/** The reply as one line of plain text (marks, escapes and link targets dropped), for previews. */
export function plainText(text: string): string {
  const runs = parseMarkdown(text).flatMap(runsOf);
  return runs.map(inlineText).join(" ").replace(/\s+/g, " ").trim();
}
