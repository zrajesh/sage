/**
 * Home route (design 04, section 3). The heading is rendered on the server from the owner's profile,
 * so the greeting and date follow the owner's time zone; the sections load in the browser.
 */
import Link from "next/link";
import { greetingFor, headingDate } from "@/features/home/greeting";
import { HomeScreen } from "@/features/home/home-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { ownerHeading } from "@/server/modules/access/profile";
import { isOnboarded } from "@/server/modules/onboarding/service";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";

export const metadata = { title: "Home" };

/** Shown until the owner finishes onboarding (ONB-1), so a new owner knows where to start. */
function SetupPrompt() {
  return (
    <section
      aria-label="Set up"
      className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm">Tell Sage about you, your projects and your notes to get started.</p>
      <Link
        href="/onboarding"
        className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-md bg-accent px-3 text-sm font-medium text-accent-fg hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-8"
      >
        Set up Sage
      </Link>
    </section>
  );
}

/** `?briefing=weekly` opens the weekly review on Home (the link in its notification). */
export default async function HomePage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { briefing } = await props.searchParams;
  const userId = await requirePageSession();
  const [{ name, today, hour }, isSetUp] = await withOwner(getDb(), userId, (tx) =>
    Promise.all([ownerHeading(tx), isOnboarded(tx)]),
  );
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{greetingFor({ name, hour })}</h1>
        <p className="font-mono text-sm text-muted">{headingDate(today)}</p>
      </header>
      {isSetUp ? null : <SetupPrompt />}
      <HomeScreen today={today} briefingKind={briefing === "weekly" ? "weekly" : "daily"} />
    </div>
  );
}
