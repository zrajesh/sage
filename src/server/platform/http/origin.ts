/**
 * Origin check for state-changing requests (architecture 06, section 6).
 * Public: assertSameOrigin(request, appUrl). Safe methods pass; anything else must carry an Origin
 * (or, failing that, a Referer) that matches the app's own origin, otherwise 403.
 */
import { errors } from "./api-error";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function originOf(value: string | null): string | undefined {
  if (value === null) {
    return undefined;
  }
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}

export function assertSameOrigin(request: Request, appUrl: string): void {
  const { method, headers } = request;
  if (SAFE_METHODS.has(method.toUpperCase())) {
    return;
  }
  const claimed = originOf(headers.get("origin")) ?? originOf(headers.get("referer"));
  if (claimed === undefined || claimed !== new URL(appUrl).origin) {
    throw errors.forbidden();
  }
}
