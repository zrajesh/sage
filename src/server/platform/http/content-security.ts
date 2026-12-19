/**
 * Nonce content security policy for pages (architecture 06, section 8; ADR-008, ADR-140).
 * Public: newNonce(), pagePolicy({ nonce, isDev }), CSP_HEADER.
 * Scripts run only with this request's nonce ('strict-dynamic' lets them load the app's chunks);
 * everything else comes from the app's own origin. Pages render dynamically, so each one gets
 * a fresh nonce.
 */

/** Report-only while the policy is introduced: browsers report violations but block nothing. */
export const CSP_HEADER = "Content-Security-Policy-Report-Only";

/** 128 random bits, base64. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export function pagePolicy(input: { nonce: string; isDev: boolean }): string {
  const { nonce, isDev } = input;
  // React needs eval only for development error overlays, never in a production build.
  const devScript = isDev ? " 'unsafe-eval'" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${devScript}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // React writes style attributes (positions, sizes); they cannot carry a nonce.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
