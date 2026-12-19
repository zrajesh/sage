/**
 * The page a request was for, so a failure page can offer to go back to it. Public:
 * PAGE_PATH_HEADER (set by the proxy on every page request, replacing any incoming value) and
 * safeReturnPath(), which keeps only same-site paths so the value can never send the owner away.
 */
export const PAGE_PATH_HEADER = "x-sage-page-path";

const MAX_PATH_LENGTH = 512;

export function safeReturnPath(value: string | null | undefined): string {
  if (typeof value !== "string" || value.length > MAX_PATH_LENGTH) {
    return "/";
  }
  // One leading slash, then no second slash or backslash (protocol-relative) and no control characters.
  const hasControl = Array.from({ length: value.length }, (_, index) =>
    value.charCodeAt(index),
  ).some((code) => code < 0x20 || code === 0x7f);
  const isSameSite = !hasControl && /^\/(?![/\\])[^\\]*$/u.test(value);
  return isSameSite ? value : "/";
}
