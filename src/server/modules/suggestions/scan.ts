/**
 * Detector sources (PRO-1, ADR-083). Responsibility: read the facts each detector needs, one source
 * at a time and each with a time limit, so a slow or failing source leaves its suggestions as they
 * were instead of resolving them. Mail is read only while Gmail is connected and switched on; once
 * it is not, there is no unanswered mail to suggest. Public: gatherFindings, type ScanDeps,
 * type KindFindings.
 */
import type { SuggestionKind } from "@/contracts/suggestions";
import { ownerTimeZone, ownerToday } from "@/server/modules/access/service";
import { monitoredTopics } from "@/server/modules/automations/service";
import type { NeedsReplyItem } from "@/server/modules/gmail/service";
import { isSourceEnabled } from "@/server/modules/integrations/service";
import { inactiveProjects } from "@/server/modules/projects/service";
import { STALE_DAYS } from "@/server/modules/projects/health";
import { topicChanges } from "@/server/modules/research/service";
import { openTasksDueBy, projectTaskReader } from "@/server/modules/tasks/service";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { withinTime } from "@/server/platform/time/time-limit";
import {
  DEADLINE_DAYS,
  detectDeadlines,
  detectInactiveProjects,
  detectTopicChanges,
  detectUnansweredMail,
  type Finding,
} from "./detectors";

export type ScanDeps = {
  db: Db;
  userId: string;
  now: () => Date;
  /** Gmail's needs-reply list; may throw when the provider fails or the account is not usable. */
  needsReply: (signal: AbortSignal) => Promise<NeedsReplyItem[]>;
  /** How long one source may take; tests shorten it. */
  sourceTimeoutMs?: number;
};

/**
 * The findings of one detector, or undefined when its source could not be read. `complete` is false
 * when a read reached its limit: then a suggestion that was not found may still apply.
 */
export type KindFindings = {
  kind: SuggestionKind;
  findings: Finding[] | undefined;
  complete: boolean;
};

type Read = { findings: Finding[]; complete: boolean };

const SOURCE_TIMEOUT_MS = 10_000;
const DAY_MS = 86_400_000;

type Clock = { today: string; timeZone: string; now: Date };

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(at);
}

function limitOf(deps: ScanDeps): number {
  return deps.sourceTimeoutMs ?? SOURCE_TIMEOUT_MS;
}

/** One source read; a failure or time-out gives undefined, never an error for the scan. */
async function read(
  deps: ScanDeps,
  work: (signal: AbortSignal) => Promise<Read>,
): Promise<Read | undefined> {
  try {
    return await withinTime(limitOf(deps), work);
  } catch {
    return undefined;
  }
}

/** Sage's own reads: in the owner's transaction, cancelled by Postgres on time-out. */
function ownRead(deps: ScanDeps, work: (tx: Tx) => Promise<Read>): Promise<Read | undefined> {
  const { db, userId } = deps;
  return read(deps, () =>
    withOwner(db, userId, async (tx) => {
      await tx`select set_config('statement_timeout', ${String(limitOf(deps))}, true)`;
      return await work(tx);
    }),
  );
}

async function deadlines(tx: Tx, clock: Clock): Promise<Read> {
  const { today } = clock;
  const { tasks, complete } = await openTasksDueBy(tx, {
    ...{ today, by: addDays(today, DEADLINE_DAYS) },
  });
  return { findings: detectDeadlines(tasks, today), complete };
}

async function projects(tx: Tx, clock: Clock): Promise<Read> {
  const { now, timeZone } = clock;
  const before = new Date(now.getTime() - STALE_DAYS * DAY_MS);
  const { projects: rows, complete } = await inactiveProjects(tx, {
    ...{ tasks: projectTaskReader, before },
  });
  const findings = detectInactiveProjects(
    rows.map(({ id, name, lastActivityAt }) => ({
      ...{ id, name, lastActivityOn: localDate(lastActivityAt, timeZone) },
      idleDays: Math.floor((now.getTime() - lastActivityAt.getTime()) / DAY_MS),
    })),
  );
  return { findings, complete };
}

async function topics(tx: Tx): Promise<Read> {
  const changes = await topicChanges(tx, await monitoredTopics(tx));
  const findings = detectTopicChanges(
    changes.map(({ topic, latestReportId, previousFinishedAt, newSources }) => ({
      ...{ topic, latestReportId, newSources },
      previousFinishedOn: previousFinishedAt.toISOString().slice(0, 10),
    })),
  );
  return { findings, complete: true };
}

async function mail(deps: ScanDeps): Promise<Read | undefined> {
  const { db, userId } = deps;
  const enabled = await withOwner(db, userId, (tx) => isSourceEnabled(tx, "gmail")).catch(
    () => undefined,
  );
  if (enabled === undefined) return undefined;
  if (!enabled) return { findings: [], complete: true };
  return await read(deps, async (signal) => ({
    complete: true,
    findings: detectUnansweredMail(
      (await deps.needsReply(signal)).map(
        ({ threadId, messageId, subject, from: { name, email }, waitingDays }) => ({
          ...{ threadId, messageId, subject, waitingDays },
          from: name || email,
        }),
      ),
    ),
  }));
}

/** What every detector finds for the owner now, each read on its own. */
export async function gatherFindings(deps: ScanDeps): Promise<KindFindings[]> {
  const { db, userId, now } = deps;
  const clock = await withOwner(db, userId, async (tx) => ({
    today: await ownerToday(tx),
    timeZone: await ownerTimeZone(tx),
    now: now(),
  }));
  const reads: [SuggestionKind, Read | undefined][] = [
    ["deadline_at_risk", await ownRead(deps, (tx) => deadlines(tx, clock))],
    ["inactive_project", await ownRead(deps, (tx) => projects(tx, clock))],
    ["unanswered_mail", await mail(deps)],
    ["topic_changed", await ownRead(deps, topics)],
  ];
  return reads.map(([kind, result]) => ({
    kind,
    ...(result ?? { findings: undefined, complete: false }),
  }));
}
