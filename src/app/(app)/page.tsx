/**
 * Home route (design 04, section 3). The heading is rendered on the server from the owner's profile,
 * so the greeting and date follow the owner's time zone. Every section's first data is loaded on
 * the server too (ADR-148); a section whose read fails there loads in the browser.
 */
import Link from "next/link";
import type { BriefingKind } from "@/contracts/briefings";
import { latestBriefingSchema } from "@/contracts/briefings";
import { notificationListSchema } from "@/contracts/notifications";
import { projectOverviewListSchema } from "@/contracts/projects";
import { suggestionListSchema } from "@/contracts/suggestions";
import { taskListSchema } from "@/contracts/tasks";
import { runPageSchema } from "@/contracts/activity";
import { approvalItems } from "@/features/approvals/api";
import { greetingFor, headingDate } from "@/features/home/greeting";
import { HomeScreen, type HomeInitial } from "@/features/home/home-screen";
import { requirePageSession } from "@/server/modules/access/page-guard";
import { ownerHeading } from "@/server/modules/access/profile";
import { listApprovalsResponse } from "@/server/modules/approvals/endpoints";
import { latestBriefingResponse } from "@/server/modules/briefings/endpoints";
import { listNotificationsResponse } from "@/server/modules/notifications/endpoints";
import { isOnboarded } from "@/server/modules/onboarding/service";
import { projectOverviewResponse } from "@/server/modules/projects/endpoints";
import { listSuggestionsResponse } from "@/server/modules/suggestions/endpoints";
import { listTasksResponse } from "@/server/modules/tasks/endpoints";
import { projectTaskReader } from "@/server/modules/tasks/service";
import { listRunsResponse } from "@/server/modules/usage/endpoints";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { initialData, pageRequest } from "@/server/platform/http/initial-data";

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
        className="inline-flex min-h-8 coarse:min-h-tap shrink-0 items-center justify-center rounded-md bg-accent px-3 text-sm font-medium text-accent-fg hover:bg-accent-hover focus-ring"
      >
        Set up Sage
      </Link>
    </section>
  );
}

/** Each section's first data, read with the same endpoint code and paths its browser loader uses. */
async function homeInitial(userId: string, kind: BriefingKind): Promise<HomeInitial> {
  const owner = (path: string) => ({ request: pageRequest(path), userId });
  const [briefing, approvals, tasks, running, suggestions, projects, notifications] =
    await Promise.all([
      initialData(
        () => latestBriefingResponse(owner(`/api/v1/briefings?kind=${kind}`)),
        latestBriefingSchema,
      ),
      initialData(() => listApprovalsResponse(userId), approvalItems),
      initialData(() => listTasksResponse(owner("/api/v1/tasks?view=today")), taskListSchema),
      initialData(
        () => listRunsResponse(owner("/api/v1/activity?filter=running&limit=5")),
        runPageSchema,
      ),
      initialData(
        () => listSuggestionsResponse(owner("/api/v1/suggestions")),
        suggestionListSchema,
      ),
      initialData(
        () =>
          projectOverviewResponse({
            ...owner("/api/v1/projects/overview"),
            tasks: projectTaskReader,
          }),
        projectOverviewListSchema,
      ),
      initialData(
        () => listNotificationsResponse(owner("/api/v1/notifications?filter=all")),
        notificationListSchema,
      ),
    ]);
  return { briefing, approvals, tasks, running, suggestions, projects, notifications };
}

/** `?briefing=weekly` opens the weekly review on Home (the link in its notification). */
export default async function HomePage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { briefing } = await props.searchParams;
  const kind = briefing === "weekly" ? "weekly" : "daily";
  const userId = await requirePageSession();
  const [[{ name, today, hour }, isSetUp], initial] = await Promise.all([
    withOwner(getDb(), userId, (tx) => Promise.all([ownerHeading(tx), isOnboarded(tx)])),
    homeInitial(userId, kind),
  ]);
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{greetingFor({ name, hour })}</h1>
        <p className="font-mono text-sm text-muted">{headingDate(today)}</p>
      </header>
      {isSetUp ? null : <SetupPrompt />}
      <HomeScreen today={today} briefingKind={kind} initial={initial} />
    </div>
  );
}
