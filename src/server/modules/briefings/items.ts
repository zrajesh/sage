/**
 * Briefing items and sections (BRF-3, BRF-4, ADR-073). Responsibility: the shapes a briefing is
 * stored in, and turning one source record into an item that links to that record (a Sage page,
 * or the provider's page for outside records). Pure.
 * Public: the briefing types, itemsOf, unavailableOf, section, taskItem, mailItem, repoItem,
 * eventItem, runItem, projectItem, byPriorityThenDue, plural.
 */

export type SourceId = "calendar" | "tasks" | "mail" | "github" | "work" | "projects";

/** What one source gave: its items, or why there are none to show. */
export type Source<T> =
  { status: "ok"; items: readonly T[] } | { status: "not_connected" } | { status: "unavailable" };

export type BriefingItem = {
  /** Stable within a briefing: the source and the record's id. */
  key: string;
  source: SourceId;
  title: string;
  detail: string;
  /** The source record: a Sage page, or the provider's page for outside records. */
  href: string;
  /** True when the title came from outside Sage (mail, invitations, GitHub). */
  external: boolean;
};

export type BriefingSection = {
  id: string;
  title: string;
  items: BriefingItem[];
  /** Shown with or instead of the items: empty, more items, or the source could not be read. */
  note: string | null;
};

export type UnavailableSource = {
  source: SourceId;
  reason: "not_connected" | "unavailable";
  message: string;
};

export type BriefingContent = {
  kind: "daily" | "weekly";
  /** Owner-local dates, inclusive. */
  from: string;
  to: string;
  summary: string;
  sections: BriefingSection[];
  focus: BriefingItem[];
  unavailable: UnavailableSource[];
};

export type EventInput = {
  id: string;
  title: string;
  start: string;
  isAllDay: boolean;
  day: string;
  /** The provider's page for the event; outside data, used only when it is a Google Calendar page. */
  link: string;
};
export type TaskInput = {
  id: string;
  title: string;
  priority: "low" | "medium" | "high";
  dueDate: string | null;
  completedOn?: string | null;
};
export type MailInput = { threadId: string; subject: string; from: string; waitingDays: number };
export type RepoInput = {
  id: string;
  kind: "pull_request_opened" | "issue_opened" | "check_failed";
  repository: string;
  number: number | null;
  title: string;
};
export type RunInput = { id: string; title: string; status: string };
export type ProjectInput = { id: string; name: string; completed: number; added: number };

const SECTION_LIMIT = 10;
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 } as const;

const SOURCE_NAMES: Record<SourceId, string> = {
  calendar: "Calendar",
  tasks: "Tasks",
  mail: "Mail",
  github: "GitHub",
  work: "Running work",
  projects: "Projects",
};

const REPO_KINDS: Record<RepoInput["kind"], string> = {
  pull_request_opened: "Pull request opened",
  issue_opened: "Issue opened",
  check_failed: "Check failed",
};

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

export function unavailableOf(
  source: SourceId,
  result: Source<unknown>,
): UnavailableSource | undefined {
  const name = SOURCE_NAMES[source];
  if (result.status === "not_connected") {
    return { source, reason: "not_connected", message: `${name} is not connected.` };
  }
  if (result.status === "unavailable") {
    return { source, reason: "unavailable", message: `${name} could not be read just now.` };
  }
  return undefined;
}

export function itemsOf<T>(result: Source<T>): readonly T[] {
  return "items" in result ? result.items : [];
}

type SectionSpec = {
  id: string;
  title: string;
  empty: string;
  /** Why the section's source could not be read, if it could not. */
  missing?: UnavailableSource | undefined;
};

export function section(spec: SectionSpec, items: readonly BriefingItem[]): BriefingSection {
  const { id, title, empty, missing } = spec;
  const shown = items.slice(0, SECTION_LIMIT);
  const more = items.length - shown.length;
  const counted = more > 0 ? `And ${plural(more, "more item")}.` : null;
  const note = missing?.message ?? (shown.length === 0 ? empty : counted);
  return { id, title, items: shown, note };
}

export function taskItem(task: TaskInput, detail: string): BriefingItem {
  const { id, title } = task;
  const href = `/tasks/${id}`;
  return { key: `tasks:${id}`, source: "tasks", title, detail, href, external: false };
}

export function byPriorityThenDue(a: TaskInput, b: TaskInput): number {
  const { priority: first, dueDate: firstDue } = a;
  const { priority: second, dueDate: secondDue } = b;
  const rank = PRIORITY_RANK[first] - PRIORITY_RANK[second];
  return rank !== 0 ? rank : (firstDue ?? "9999").localeCompare(secondDue ?? "9999");
}

export function mailItem({ threadId, subject, from, waitingDays }: MailInput): BriefingItem {
  const waited = waitingDays === 0 ? "Arrived today" : `Waiting ${plural(waitingDays, "day")}`;
  return {
    ...{ key: `mail:${threadId}`, source: "mail", title: subject || "(no subject)" },
    detail: `${from} · ${waited}`,
    href: `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(threadId)}`,
    external: true,
  };
}

export function repoItem({ id, kind, repository, number, title }: RepoInput): BriefingItem {
  const path = kind === "issue_opened" ? "issues" : "pull";
  const numbered = number === null ? "" : `/${path}/${String(number)}`;
  const suffix = number === null ? "" : ` #${String(number)}`;
  return {
    ...{ key: `github:${id}`, source: "github", title },
    detail: `${REPO_KINDS[kind]} · ${repository}${suffix}`,
    href: `https://github.com/${repository}${numbered}`,
    external: true,
  };
}

const CALENDAR_HOSTS = new Set(["www.google.com", "calendar.google.com"]);

/** The event's own page when it is an https Google Calendar address, else undefined. */
function calendarPage(link: string): string | undefined {
  if (!URL.canParse(link)) {
    return undefined;
  }
  const { protocol, hostname, pathname, href } = new URL(link);
  const isCalendar = protocol === "https:" && CALENDAR_HOSTS.has(hostname);
  return isCalendar && pathname.startsWith("/calendar/") ? href : undefined;
}

/** Links to the event itself (BRF-3); the day in Google Calendar when the link is missing or odd. */
export function eventItem(event: EventInput, timeOf: (iso: string) => string): BriefingItem {
  const { id, title, start, isAllDay, day, link } = event;
  return {
    ...{ key: `calendar:${id}`, source: "calendar", title: title || "(no title)" },
    detail: isAllDay ? "All day" : timeOf(start),
    href:
      calendarPage(link) ??
      `https://calendar.google.com/calendar/r/day/${day.replaceAll("-", "/")}`,
    external: true,
  };
}

export function runItem({ id, title, status }: RunInput): BriefingItem {
  const detail = status === "awaiting_quota" ? "Waiting for model quota" : "Running";
  const href = `/activity/runs/${id}`;
  return { key: `work:${id}`, source: "work", title, detail, href, external: false };
}

export function projectItem({ id, name, completed, added }: ProjectInput): BriefingItem {
  const detail = `${plural(completed, "task")} done, ${String(added)} added`;
  const href = `/projects/${id}`;
  return { key: `projects:${id}`, source: "projects", title: name, detail, href, external: false };
}
