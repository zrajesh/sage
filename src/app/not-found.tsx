/**
 * Page not found (design 04, section 23). Rendered on each request so its scripts carry the
 * request's nonce (ADR-140); a prerendered page would have none.
 */
import { connection } from "next/server";
import { Logo } from "@/components/logo";

export const metadata = { title: "Page not found" };

export default async function NotFound() {
  await connection();
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="flex w-full max-w-[400px] flex-col gap-6">
        <div className="flex flex-col gap-2 text-accent">
          <Logo size={32} />
          <h1 className="text-3xl font-semibold text-text">Page not found</h1>
          <p className="text-muted">This page does not exist or has moved.</p>
        </div>
        {/* A plain anchor: the framework link in this root boundary would add 3 KB to every route. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/"
          className="inline-flex h-10 w-fit items-center rounded-md bg-accent px-4 font-medium text-accent-fg hover:bg-accent-hover focus-ring coarse:min-h-tap"
        >
          Go home
        </a>
      </div>
    </main>
  );
}
