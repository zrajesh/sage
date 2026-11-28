/**
 * Cookie helpers. Public: readCookie, serializeCookie, clearCookie.
 * All cookies are httpOnly and SameSite=Lax; `secure` adds the Secure flag and the __Host- prefix
 * (which also pins Path=/ and forbids a Domain), used whenever the app runs on https.
 */
export type CookieOptions = { secure: boolean; expires?: Date; maxAgeSeconds?: number };

export function cookieName(base: string, secure: boolean): string {
  return secure ? `__Host-${base}` : base;
}

export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (header === null) {
    return undefined;
  }
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) {
      return part.slice(index + 1).trim();
    }
  }
  return undefined;
}

export function serializeCookie(name: string, value: string, options: CookieOptions): string {
  const { secure, expires, maxAgeSeconds } = options;
  const parts = [`${name}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax"];
  if (secure) {
    parts.push("Secure");
  }
  if (expires !== undefined) {
    parts.push(`Expires=${expires.toUTCString()}`);
  }
  if (maxAgeSeconds !== undefined) {
    parts.push(`Max-Age=${maxAgeSeconds}`);
  }
  return parts.join("; ");
}

export function clearCookie(name: string, secure: boolean): string {
  return serializeCookie(name, "", { secure, expires: new Date(0), maxAgeSeconds: 0 });
}
