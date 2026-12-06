/**
 * Briefing sources (BRF-1, BRF-2, BRF-4, ADR-073). Responsibility: read each source a briefing or
 * review lists, one at a time and each with a time limit, so a slow or failing source is reported
 * as unavailable instead of blanking the others. Outside sources (Calendar, Gmail) come through
 * readers the caller supplies; Sage's own records are read in the owner's transaction.
 * Public: gatherDaily, gatherWeekly, addDays, type BriefingDeps, type BriefingReaders.
 */
import { ownerTimeZone, ownerToday } from "@/server/modules/access/service";
import type { NeedsReplyItem } from "@/server/modules/gmail/service";
import { recentRepositoryEvents } from "@/server/modules/github/service";
import { isSourceEnabled } from "@/server/modules/integrations/service";
import { projectNames } from "@/server/modules/projects/service";
import {
  completedTasks,
  dueTasks,
  projectMovement,
  slippedTasks,
  upcomingTasks,
} from "@/server/modules/tasks/service";
import { listRuns } from "@/server/modules/usage/service";
import type { CalendarEvent } from "@/server/platform/calendar/types";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import type { DailyInput } from "./daily";
import type { EventInput, RepoInput, RunInput, Source, TaskInput } from "./items";
import type { WeeklyInput } from "./weekly";

/** Reads of outside sources; each may throw when the provider fails or the account is not usable. */
export type BriefingReaders = {
  /** Events overlapping the instants [from, to); stops early once `signal` is aborted. */
  events: (range: { from: string; to: string }, signal: AbortSignal) => Promise<CalendarEvent[]>;
  needsReply: (signal: AbortSignal) => Promise<NeedsReplyItem[]>;
};

export type BriefingDeps = {
  db: Db;
  userId: string;
  now: () => Date;
  readers: BriefingReaders;
  /** How long one source may take; tests shorten it. */
  sourceTimeoutMs?: number;
};

/** A source that has not answered by then is reported as unavailable (coding standards 6). */
const SOURCE_TIMEOUT_MS = 10_000;
const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;
const RUN_LIMIT = 20;

/** The ISO date `days` after `date` (negative goes back). */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Runs `work` with a time limit. On time-out the signal is aborted so the work stops at its next
 * check instead of running on unseen (database reads also carry a statement time-out).
 */
async function withinTime<T>(
  limitMs: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Briefing source did not answer in time");
      controller.abort(error);
      reject(error);
    }, limitMs);
  });
  try {
    return await Promise.race([work(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** Sage's own reads for one source: in the owner's transaction, cancelled by Postgres on time-out. */
function ownRead<T>(deps: BriefingDeps, work: (tx: Tx) => Promise<T>): Promise<T> {
  const { db, userId } = deps;
  return withOwner(db, userId, async (tx) => {
    await tx`select set_config('statement_timeout', ${String(limitOf(deps))}, true)`;
    return await work(tx);
  });
}

function limitOf(deps: BriefingDeps): number {
  return deps.sourceTimeoutMs ?? SOURCE_TIMEOUT_MS;
}

/** Reads one source; a failure or time-out becomes "unavailable", never an error for the briefing. */
async function read<T>(
  deps: BriefingDeps,
  work: (signal: AbortSignal) => Promise<readonly T[]>,
): Promise<Source<T>> {
  try {
    return { status: "ok", items: await withinTime(limitOf(deps), work) };
  } catch {
    return { status: "unavailable" };
  }
}

/** Reads an integration source only when it is connected and switched on. */
async function readConnected<T>(
  deps: BriefingDeps,
  source: "gmail" | "calendar" | "github",
  work: (signal: AbortSignal) => Promise<readonly T[]>,
): Promise<Source<T>> {
  const { db, userId } = deps;
  const enabled = await withOwner(db, userId, (tx) => isSourceEnabled(tx, source)).catch(
    () => undefined,
  );
  if (enabled === undefined) {
    return { status: "unavailable" };
  }
  return enabled ? await read(deps, work) : { status: "not_connected" };
}

type Day = { date: string; timeZone: string; from: string; to: string };

/** The owner's date and time zone, and the instants their day starts and ends. */
async function ownerDay(tx: Tx): Promise<Day> {
  const date = await ownerToday(tx);
  const timeZone = await ownerTimeZone(tx);
  const rows = await tx<{ start: Date; end: Date }[]>`
    select (${date}::date::timestamp at time zone ${timeZone}) as start,
      ((${date}::date + 1)::timestamp at time zone ${timeZone}) as end`;
  const fallback = {
    start: new Date(`${date}T00:00:00.000Z`),
    end: new Date(`${addDays(date, 1)}T00:00:00.000Z`),
  };
  const [{ start, end } = fallback] = rows;
  return { date, timeZone, from: start.toISOString(), to: end.toISOString() };
}

function localDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(iso));
}

function eventsOf(events: readonly CalendarEvent[], timeZone: string): EventInput[] {
  return events.map(({ id, title, start, isAllDay }) => ({
    ...{ id, title, start, isAllDay },
    day: isAllDay ? start.slice(0, 10) : localDate(start, timeZone),
  }));
}

function runTitle(driver: string): string {
  return driver === "stream" ? "Chat reply" : "Background work";
}

async function runningWork(tx: Tx): Promise<RunInput[]> {
  const { items } = await listRuns(tx, {
    limit: RUN_LIMIT,
    position: undefined,
    filter: "running",
  });
  return items.map(({ id, driver, status }) => ({ id, title: runTitle(driver), status }));
}

async function repositoryEvents(tx: Tx, since: Date): Promise<RepoInput[]> {
  const rows = await recentRepositoryEvents(tx, since);
  return rows.map(({ id, kind, repository, number, title }) => ({
    ...{ id, kind, repository, number, title },
  }));
}

/** Everything the daily briefing lists, each source read on its own (BRF-1, BRF-4). */
export async function gatherDaily(deps: BriefingDeps): Promise<DailyInput> {
  const { db, userId, now, readers } = deps;
  const own = <T>(work: (tx: Tx) => Promise<readonly T[]>) => read(deps, () => ownRead(deps, work));
  const day = await withOwner(db, userId, ownerDay);
  const { date, timeZone, from, to } = day;
  const since = new Date(now().getTime() - DAY_MS);
  const calendar = await readConnected(deps, "calendar", async (signal) =>
    eventsOf(await readers.events({ from, to }, signal), timeZone),
  );
  const mail = await readConnected(deps, "gmail", async (signal) =>
    (await readers.needsReply(signal)).map(({ threadId, subject, from: sender, waitingDays }) => {
      const { name, email } = sender;
      return { threadId, subject, waitingDays, from: name || email };
    }),
  );
  const github = await readConnected(deps, "github", () =>
    ownRead(deps, (tx) => repositoryEvents(tx, since)),
  );
  const tasks = await own<TaskInput>((tx) => dueTasks(tx, date));
  const work = await own(runningWork);
  const format = new Intl.DateTimeFormat("en-GB", { timeZone, timeStyle: "short" });
  const timeOf = (iso: string) => format.format(new Date(iso));
  return { date, events: calendar, tasks, mail, github, work, timeOf };
}

/** One week's activity, ending on the owner's date, and the week ahead (BRF-2). */
export async function gatherWeekly(deps: BriefingDeps): Promise<WeeklyInput> {
  const { db, userId } = deps;
  return await withOwner(db, userId, async (tx) => {
    const { date: today, timeZone } = await ownerDay(tx);
    const from = addDays(today, 1 - WEEK_DAYS);
    const week = { from, to: today, timeZone };
    const completed = await completedTasks(tx, week);
    const slipped = await slippedTasks(tx, { from, to: today, today });
    const next = await upcomingTasks(tx, {
      from: addDays(today, 1),
      to: addDays(today, WEEK_DAYS),
    });
    const movement = await projectMovement(tx, week);
    const names = await projectNames(
      tx,
      movement.map(({ projectId }) => projectId),
    );
    const projects = movement.flatMap(({ projectId, completed: done, added }) => {
      const name = names.get(projectId);
      return name === undefined ? [] : [{ id: projectId, name, completed: done, added }];
    });
    return { from, to: today, completed, slipped, projects, next };
  });
}
