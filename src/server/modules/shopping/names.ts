/**
 * Product name matching shared by the comparison and the price watch. Responsibility: decide
 * whether one product name names another, word by word, keeping numbers and short words so that
 * "Buds 2" and "Buds Max" stay different products. Public: tokensOf, namesProduct.
 */

/** Every word and number of a name, lower case. */
export const tokensOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Whether `needle` appears in `haystack` as whole consecutive tokens. */
function containsRun(haystack: readonly string[], needle: readonly string[]): boolean {
  const last = haystack.length - needle.length;
  for (let start = 0; start <= last; start += 1) {
    if (needle.every((token, offset) => haystack[start + offset] === token)) return true;
  }
  return false;
}

/**
 * How well `named` names the product called `listed`: 2 the same name, 1 the name (two words or
 * more) inside the longer listing name ("Corvo Pods ANC" in "Corvo Pods ANC, CRV-ANC5"), 0 not.
 */
export function namesProduct(named: string, listed: string): 0 | 1 | 2 {
  const wanted = tokensOf(named);
  const tokens = tokensOf(listed);
  if (wanted.length > 0 && tokens.join(" ") === wanted.join(" ")) return 2;
  return wanted.length >= 2 && containsRun(tokens, wanted) ? 1 : 0;
}
