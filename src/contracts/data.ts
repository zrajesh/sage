/** Data export and deletion in Settings (ACC-5, ACC-6; design 04 section 21, Data; ADR-097). */

/** Error code when export or deletion needs a fresh sign-in (security 6). */
export const REAUTH_REQUIRED = "reauth_required";

/** Sign-in start that comes back to Settings → Data afterwards. */
export const REAUTH_URL = "/api/v1/auth/github/start?return=settings-data";

export const EXPORT_URL = "/api/v1/data/export";
