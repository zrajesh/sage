/** Sign-in screen (design 04, section 1). Server-rendered; the button is a plain link. */
import { Logo } from "@/components/logo";

type SearchParams = Promise<{ error?: string }>;

const MESSAGES: Record<string, string> = {
  refused: "This account cannot sign in to this Sage.",
  failed: "GitHub sign-in failed. Try again.",
};

export const metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: SearchParams }) {
  const { error } = await searchParams;
  const message = error === undefined ? undefined : MESSAGES[error];
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="flex w-full max-w-[400px] flex-col gap-6">
        <div className="flex flex-col gap-2 text-accent">
          <Logo size={32} />
          <h1 className="text-3xl font-semibold text-text">Welcome back</h1>
          <p className="text-muted">Sign in to continue.</p>
        </div>
        {message === undefined ? null : (
          <p
            role="alert"
            className="rounded-md border border-danger bg-danger-soft px-3 py-2 text-danger-soft-fg"
          >
            {message}
          </p>
        )}
        {/* An API redirect, not a page: a plain anchor is required so the browser follows it. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/api/v1/auth/github/start"
          className="flex h-12 w-full items-center justify-center rounded-md bg-accent px-4 font-medium text-accent-fg hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Continue with GitHub
        </a>
      </div>
    </main>
  );
}
