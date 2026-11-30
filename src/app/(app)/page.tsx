/**
 * Home route (design 04, section 3). The heading is rendered on the server from the owner's profile,
 * so the greeting and date follow the owner's time zone; the sections load in the browser.
 */
import { greetingFor, headingDate } from "@/features/home/greeting";
import { HomeScreen } from "@/features/home/home-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { ownerHeading } from "@/server/modules/access/profile";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";

export const metadata = { title: "Home" };

export default async function HomePage() {
  const userId = await requirePageSession();
  const { name, today, hour } = await withOwner(getDb(), userId, (tx) => ownerHeading(tx));
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{greetingFor({ name, hour })}</h1>
        <p className="font-mono text-sm text-muted">{headingDate(today)}</p>
      </header>
      <HomeScreen />
    </div>
  );
}
