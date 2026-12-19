/**
 * Request proxy. Responsibility: give every page request a fresh nonce and its content security
 * policy (ADR-140). The framework reads the policy from the request headers and puts the nonce on
 * its own scripts; the same policy goes out on the response.
 */
import { NextResponse, type NextRequest } from "next/server";
import { CSP_HEADER, newNonce, pagePolicy } from "@/server/platform/http/content-security";

export function proxy(request: NextRequest): NextResponse {
  const policy = pagePolicy({ nonce: newNonce(), isDev: process.env.NODE_ENV === "development" });
  const headers = new Headers(request.headers);
  headers.set(CSP_HEADER, policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(CSP_HEADER, policy);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: API answers are JSON and static files carry no scripts.
      source: "/((?!api/|_next/static|_next/image|sw\\.js|icon|apple-icon|manifest).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
