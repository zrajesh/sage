/**
 * The recent sign-in rule (security 6; ADR-097, ADR-137): its error code and where signing in again
 * may return to. Kept apart from the data contract so the app shell loads only these few lines.
 */
/** Error code when a change needs a fresh sign-in (security 6). */
export const REAUTH_REQUIRED = "reauth_required";

/**
 * Where a sign-in may return to (ADR-097, ADR-137). A fixed allowlist, so the value can never become
 * an open redirect.
 */
export const RETURN_PATHS = {
  "settings-data": "/settings#data",
  settings: "/settings",
  integrations: "/integrations",
} as const;
export type ReturnTarget = keyof typeof RETURN_PATHS;

const SIGN_IN_START = "/api/v1/auth/github/start";

/** Sign-in start that comes back to Settings → Data afterwards. */
export const REAUTH_URL = `${SIGN_IN_START}?return=settings-data`;

/** Sign-in start that comes back to the screen at `pathname` when it is allowlisted, else home. */
export function reauthUrlFor(pathname: string): string {
  const match = Object.entries(RETURN_PATHS).find(([, path]) => path === pathname);
  return match === undefined ? SIGN_IN_START : `${SIGN_IN_START}?return=${match[0]}`;
}
