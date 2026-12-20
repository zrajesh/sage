/**
 * Web addresses the owner wrote (architecture 06 section 4 rule 2, ADR-171). A tainted run may open
 * a page only at an address that came verbatim from the owner; one the model built or changed is
 * refused before anything is fetched. Addresses are taken from the owner's own words when a run
 * starts, never from the model or from anything the run read.
 * Public: ownerUrlsOf(texts), isOwnerUrl(candidate, ownerUrls), MAX_OWNER_URLS, MAX_OWNER_URL_CHARS.
 */

/** At most this many addresses are kept per run (the newest the owner wrote). */
export const MAX_OWNER_URLS = 20;
export const MAX_OWNER_URL_CHARS = 2048;

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;
/** Punctuation that ends a sentence or closes a bracket, not part of the address. */
const TRAILING = /[.,;:!?)\]}]+$/;

/** The parser's form of an address, so "https://a.example" and "https://a.example/" agree. */
function normalized(text: string): string | undefined {
  if (!URL.canParse(text)) {
    return undefined;
  }
  const { protocol, href } = new URL(text);
  return protocol === "https:" || protocol === "http:" ? href : undefined;
}

/** The distinct http(s) addresses in the owner's texts, oldest first, newest kept when too many. */
export function ownerUrlsOf(texts: readonly string[]): string[] {
  const found: string[] = [];
  for (const text of texts) {
    for (const [match] of text.matchAll(URL_PATTERN)) {
      const href = normalized(match.replace(TRAILING, ""));
      if (href !== undefined && href.length <= MAX_OWNER_URL_CHARS && !found.includes(href)) {
        found.push(href);
      }
    }
  }
  return found.slice(-MAX_OWNER_URLS);
}

/** True when `candidate` is, after parsing, exactly one of the owner's addresses. */
export function isOwnerUrl(candidate: unknown, ownerUrls: readonly string[]): boolean {
  if (typeof candidate !== "string") {
    return false;
  }
  const href = normalized(candidate);
  return href !== undefined && ownerUrls.includes(href);
}
