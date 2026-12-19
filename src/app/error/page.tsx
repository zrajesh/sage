/**
 * Error page (design 04, section 23): where a screen goes when it fails on the server, for
 * example while the database cannot be reached. Server-rendered with no client code. The
 * reference is the ID the server logged with the failure; "Try again" reloads the page that failed.
 */
import { connection } from "next/server";
import { safeReturnPath } from "@/server/platform/http/page-path";

export const metadata = { title: "Something went wrong" };

const REFERENCE = /^[0-9a-f-]{36}$/u;

type ErrorPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ErrorPage({ searchParams }: ErrorPageProps) {
  await connection();
  const { ref, from } = await searchParams;
  const reference = typeof ref === "string" && REFERENCE.test(ref) ? ref : undefined;
  const retryPath = safeReturnPath(typeof from === "string" ? from : undefined);
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="flex w-full max-w-[400px] flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold text-text">Something went wrong on our side.</h1>
          <p className="text-muted">Try again in a moment. Nothing you saved is lost.</p>
          {reference === undefined ? null : (
            <p className="text-sm text-muted">
              Reference{" "}
              <code className="select-all break-all font-mono text-text">{reference}</code>
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          {/* Plain anchors: this page ships no client code. */}
          <a
            href={retryPath}
            className="inline-flex h-10 items-center rounded-md bg-accent px-4 font-medium text-accent-fg hover:bg-accent-hover focus-ring coarse:min-h-tap"
          >
            Try again
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/"
            className="inline-flex h-10 items-center rounded-md border border-border-strong bg-surface px-4 font-medium text-text hover:bg-surface-2 focus-ring coarse:min-h-tap"
          >
            Go home
          </a>
        </div>
      </div>
    </main>
  );
}
