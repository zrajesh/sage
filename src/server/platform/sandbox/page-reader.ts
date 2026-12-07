/**
 * Page reader for the simulated browser (ADV-3). Responsibility: turn one HTML page into what a
 * browser tool returns: title, readable text, links and forms. A single forward pass (every search
 * starts after the previous one, and an unclosed tag ends the scan), so hostile input takes linear
 * time. Scripts, styles, comments and other raw-text elements are skipped whole; nothing is
 * executed.
 * Public: readPage(html, pageUrl).
 */
import {
  BROWSER_LIMITS,
  type BrowserForm,
  type BrowserFormField,
  type BrowserPage,
} from "./browser-types";

const RAW_TEXT = new Set(["script", "style", "noscript", "template", "svg", "iframe", "object"]);
const BLOCKS = new Set([
  "p",
  "div",
  "li",
  "tr",
  "br",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "section",
  "form",
  "label",
]);
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
const ATTRIBUTE = /([a-zA-Z_:][a-zA-Z0-9_:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/gu;
const NOT_FILLED = new Set(["submit", "button", "image", "reset", "hidden"]);
const BLOCKING = new Set(["password", "file"]);
const FIELD_TAGS = new Set(["input", "textarea", "select"]);
/** Input types whose read-only value is always sent (a check box or radio is sent only when on). */
const isText = (type: string) =>
  !NOT_FILLED.has(type) && !BLOCKING.has(type) && type !== "checkbox" && type !== "radio";

type Tag = { name: string; isClosing: boolean; attributes: Map<string, string> };

type FormDraft = BrowserForm & { ids: Map<string, BrowserFormField> };

type State = {
  base: URL;
  title: string;
  text: string[];
  links: { text: string; url: string }[];
  forms: FormDraft[];
  form: FormDraft | undefined;
  link: { text: string[]; url: string } | undefined;
  label: { forId: string | undefined; text: string[] } | undefined;
  select: BrowserFormField | undefined;
  isOptionTextPending: boolean;
  labels: Map<string, string>;
};

function decode(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/giu, (whole, entity: string) => {
    if (entity.startsWith("#")) {
      const isHex = entity[1] === "x" || entity[1] === "X";
      const code = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[entity.toLowerCase()] ?? whole;
  });
}

function parseTag(source: string): Tag | undefined {
  const match = /^(\/?)([a-zA-Z][a-zA-Z0-9-]*)/u.exec(source);
  if (match === null) return undefined;
  const [whole, slash = "", name = ""] = match;
  const attributes = new Map<string, string>();
  for (const found of source.slice(whole.length).matchAll(ATTRIBUTE)) {
    const [, key = "", double, single, bare] = found;
    attributes.set(key.toLowerCase(), decode(double ?? single ?? bare ?? ""));
  }
  return { name: name.toLowerCase(), isClosing: slash === "/", attributes };
}

function absolute(href: string, base: URL): string | undefined {
  try {
    const url = new URL(href, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function clean(parts: readonly string[]): string {
  return parts.join("").replace(/\s+/gu, " ").trim();
}

const { maxForms, maxFieldsPerForm, maxLinks, maxTextChars } = BROWSER_LIMITS;
const { maxFieldValueChars, maxFieldNameChars } = BROWSER_LIMITS;

function openForm(state: State, tag: Tag): void {
  const { forms, base } = state;
  const { attributes } = tag;
  if (forms.length >= maxForms) return;
  const action = absolute(attributes.get("action") ?? "", base) ?? base.toString();
  const method = attributes.get("method")?.toLowerCase() === "post" ? "post" : "get";
  const form: FormDraft = {
    ...{ index: forms.length, action, method, fields: [], isBlocked: false },
    ...{ fixedValues: {}, ids: new Map() },
  };
  forms.push(form);
  state.form = form;
}

function fieldTypeOf(tag: Tag): string {
  const { name, attributes } = tag;
  return name === "input" ? (attributes.get("type") ?? "text").toLowerCase() : name;
}

/** Keeps a value the page sets itself; a form with more than a submission can restate is blocked. */
function addFixed(form: FormDraft, name: string, value: string): void {
  const { fixedValues } = form;
  const isFull = Object.keys(fixedValues).length >= maxFieldsPerForm;
  if (isFull || value.length > maxFieldValueChars || name.length > maxFieldNameChars) {
    form.isBlocked = true;
    return;
  }
  Object.defineProperty(fixedValues, name, { value, enumerable: true, writable: true });
}

/** Hidden fields, and read-only inputs whose value is always sent, keep the page's value. */
function isFixed(tag: Tag, type: string): boolean {
  const { name, attributes } = tag;
  return type === "hidden" || (name === "input" && attributes.has("readonly") && isText(type));
}

function addField(form: FormDraft, tag: Tag): BrowserFormField | undefined {
  const { fields, ids } = form;
  const { attributes } = tag;
  const name = attributes.get("name") ?? "";
  const type = fieldTypeOf(tag);
  if (name === "") return undefined;
  if (BLOCKING.has(type)) form.isBlocked = true;
  if (isFixed(tag, type)) {
    addFixed(form, name, attributes.get("value") ?? "");
    return undefined;
  }
  if (NOT_FILLED.has(type) || BLOCKING.has(type) || fields.length >= maxFieldsPerForm) {
    return undefined;
  }
  const label = attributes.get("aria-label") ?? attributes.get("placeholder") ?? "";
  const field: BrowserFormField = { name, type, label, isRequired: attributes.has("required") };
  if (type === "select") field.options = [];
  fields.push(field);
  const id = attributes.get("id");
  if (id !== undefined) ids.set(id, field);
  return field;
}

function onOption(state: State, tag: Tag): void {
  const options = state.select?.options;
  if (options === undefined) return;
  const value = tag.attributes.get("value");
  options.push(value ?? "");
  // An option without a value attribute submits its text.
  state.isOptionTextPending = value === undefined;
}

function onOpen(state: State, tag: Tag): void {
  const { base, form } = state;
  const { name, attributes } = tag;
  if (name === "a") {
    const url = absolute(attributes.get("href") ?? "", base);
    state.link = url === undefined ? undefined : { text: [], url };
  } else if (name === "form") {
    openForm(state, tag);
  } else if (name === "label") {
    state.label = { forId: attributes.get("for"), text: [] };
  } else if (FIELD_TAGS.has(name) && form !== undefined) {
    const field = addField(form, tag);
    if (name === "select") state.select = field;
  } else if (name === "option") {
    onOption(state, tag);
  }
}

function onClose(state: State, name: string): void {
  const { link, links, label, labels } = state;
  if (name === "a" && link !== undefined) {
    const { text, url } = link;
    if (links.length < maxLinks) links.push({ text: clean(text), url });
    state.link = undefined;
  } else if (name === "form") {
    state.form = undefined;
  } else if (name === "select") {
    state.select = undefined;
  } else if (name === "label" && label !== undefined) {
    const { forId, text } = label;
    if (forId !== undefined) labels.set(forId, clean(text));
    state.label = undefined;
  }
}

function onText(state: State, raw: string): void {
  const { text: parts, link, label, select, isOptionTextPending } = state;
  const text = decode(raw);
  parts.push(text);
  link?.text.push(text);
  label?.text.push(text);
  const options = select?.options;
  const trimmed = text.trim();
  if (isOptionTextPending && options !== undefined && trimmed !== "") {
    options[options.length - 1] = trimmed;
    state.isOptionTextPending = false;
  }
}

/** Skips a raw-text element; returns where reading continues. */
function skipRaw(lower: string, name: string, from: number): number {
  const end = lower.indexOf(`</${name}`, from);
  return end === -1 ? lower.length : end;
}

function finish(state: State): BrowserPage {
  const { base, text, forms: drafts, labels, title, links } = state;
  const full = text
    .join("")
    .replace(/[ \t\r\f\v]+/gu, " ")
    .replace(/ *\n[\n ]*/gu, "\n")
    .trim();
  const isTruncated = full.length > maxTextChars;
  const forms = drafts.map(({ ids, ...form }) => {
    for (const [id, field] of ids) {
      if (field.label === "") field.label = labels.get(id) ?? "";
    }
    return form;
  });
  return {
    ...{ url: base.toString(), title, isTruncated, links, forms },
    text: isTruncated ? full.slice(0, maxTextChars) : full,
  };
}

/**
 * Where the tag starting at `from` ends: the first ">" outside a quoted attribute value, or -1.
 * Every character is read once, so the scan stays linear.
 */
function tagEnd(html: string, from: number): number {
  let at = from;
  while (at < html.length) {
    const char = html[at];
    if (char === ">") return at;
    at += 1;
    if (char !== "=") continue;
    while (at < html.length && /\s/u.test(html[at] ?? "")) at += 1;
    const quote = html[at];
    if (quote === '"' || quote === "'") {
      const end = html.indexOf(quote, at + 1);
      if (end === -1) return -1;
      at = end + 1;
    }
  }
  return -1;
}

/** Applies one tag; returns where reading continues. */
function onTag(state: State, input: { tag: Tag; html: string; lower: string; at: number }): number {
  const { tag, html, lower, at } = input;
  const { name, isClosing } = tag;
  if (BLOCKS.has(name)) state.text.push("\n");
  if (isClosing) {
    onClose(state, name);
    return at;
  }
  if (name === "title") {
    const end = skipRaw(lower, "title", at);
    state.title = clean([decode(html.slice(at, end))]);
    return end;
  }
  if (RAW_TEXT.has(name)) return skipRaw(lower, name, at);
  onOpen(state, tag);
  return at;
}

/** Reads one page; each form lists the values the page sets itself in fixedValues. */
export function readPage(html: string, pageUrl: string): BrowserPage {
  const base = new URL(pageUrl);
  const state: State = {
    ...{ base, title: "", text: [], links: [], forms: [], labels: new Map() },
    ...{ form: undefined, link: undefined, label: undefined, select: undefined },
    isOptionTextPending: false,
  };
  // ASCII lower case once (same length, so positions match), keeping each raw-text search forward.
  const lower = html.replace(/[A-Z]/gu, (letter) => letter.toLowerCase());
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open === -1) {
      onText(state, html.slice(at));
      break;
    }
    onText(state, html.slice(at, open));
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      if (end === -1) break;
      at = end + 3;
      continue;
    }
    const close = tagEnd(html, open);
    if (close === -1) break;
    at = close + 1;
    const tag = parseTag(html.slice(open + 1, close));
    if (tag !== undefined) at = onTag(state, { tag, html, lower, at });
  }
  return finish(state);
}
