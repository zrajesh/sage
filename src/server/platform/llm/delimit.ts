/**
 * Delimiting untrusted text for prompts (security rule 4). Responsibility: make sure text placed
 * between tags cannot close or fake those tags, while leaving everything else exactly as written,
 * so a model that quotes the text shows the owner the original words (not escaped entities).
 * Public: neutralizeTags(text, names), attributeValue(text).
 */

/**
 * Characters a hostile text could slip between "<" and a tag name to dodge a plain match: white
 * space and every invisible format character (Unicode category Cf, such as soft hyphens and joiners).
 */
const INVISIBLE = "\\s\\p{Cf}";

/** Tags that would look like a change of role to a model; neutralized in every delimited text. */
const ROLE_TAGS = ["system", "instructions"] as const;

/**
 * Replaces the "<" of every opening or closing tag with one of the given names (and of role-like
 * tags) by "&lt;", in any letter case and with any spacing. Other angle brackets are kept.
 */
export function neutralizeTags(text: string, names: readonly string[]): string {
  const all = [...names, ...ROLE_TAGS];
  if (all.some((name) => !/^[a-z]+$/.test(name))) {
    throw new Error("Tag names must be plain lowercase words.");
  }
  const pattern = new RegExp(`<(?=[${INVISIBLE}]*/?[${INVISIBLE}]*(?:${all.join("|")})\\b)`, "giu");
  return text.replace(pattern, "&lt;");
}

/** Text for a double-quoted attribute: it can end neither the attribute nor the tag. */
export function attributeValue(text: string): string {
  return text.replaceAll('"', "'").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
