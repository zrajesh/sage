/**
 * Detectors (PRO-1, PRO-2, ADR-083). Responsibility: turn facts read from Sage's records and the
 * owner's connected sources into findings, each with a plain reason, its evidence and the facts that
 * decide whether a dismissed finding may return (PRO-5). Fixed rules, no model. Pure.
 * Public: detectDeadlines, detectInactiveProjects, detectUnansweredMail, detectTopicChanges,
 * the input types and type Finding.
 */
import type { Evidence, SuggestionKind } from "@/contracts/suggestions";

/** Text limits of the suggestion contract and table; outside text (subjects, titles) can be longer. */
const TEXT_LIMIT = 300;
const SUBJECT_LIMIT = 500;
const HREF_LIMIT = 2000;

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** Keeps a finding within the contract, so one long mail subject or URL cannot break the list. */
function fit(finding: Finding): Finding {
  const { title, reason, subjectKey, evidence } = finding;
  return {
    ...finding,
    title: clip(title, TEXT_LIMIT),
    reason: clip(reason, TEXT_LIMIT * 2),
    subjectKey: subjectKey.slice(0, SUBJECT_LIMIT),
    evidence: evidence.map(({ label, detail, ...rest }) => ({
      ...rest,
      label: clip(label, TEXT_LIMIT),
      detail: clip(detail, TEXT_LIMIT),
    })),
  };
}

export type Finding = {
  kind: SuggestionKind;
  subjectKey: string;
  title: string;
  reason: string;
  evidence: Evidence[];
  /** 0 to 100: how urgent the facts make it. */
  weight: number;
  /** What a dismissal is about: when these change, a dismissed finding opens again. */
  facts: Record<string, string | number | readonly string[]>;
};

export type OpenTaskFact = {
  id: string;
  title: string;
  status: string;
  priority: "low" | "medium" | "high";
  dueDate: string;
};

export type StaleProjectFact = {
  id: string;
  name: string;
  idleDays: number;
  lastActivityOn: string;
};

export type WaitingMailFact = {
  threadId: string;
  messageId: string;
  subject: string;
  from: string;
  waitingDays: number;
};

export type TopicFact = {
  topic: string;
  latestReportId: string;
  previousFinishedOn: string;
  newSources: readonly { url: string; title: string }[];
};

/** A task due within this many days that nobody has started is at risk. */
export const DEADLINE_DAYS = 2;
/** Mail waiting this many days or more is unanswered. */
export const MAIL_WAIT_DAYS = 2;
const EVIDENCE_LIMIT = 5;
const DAY_MS = 86_400_000;
const PRIORITY_WEIGHT = { high: 20, medium: 10, low: 0 } as const;
const NOT_STARTED = new Set(["inbox", "planned", "blocked"]);

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? "" : "s"}`;
}

function clampWeight(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function dueWords(days: number): string {
  if (days < 0) return `was due ${plural(-days, "day")} ago`;
  if (days === 0) return "is due today";
  if (days === 1) return "is due tomorrow";
  return `is due in ${plural(days, "day")}`;
}

/**
 * Open tasks past their due date, and tasks due within two days that are not in progress. `today`
 * is the owner's local date (YYYY-MM-DD).
 */
export function detectDeadlines(tasks: readonly OpenTaskFact[], today: string): Finding[] {
  return tasks.flatMap((task) => {
    const { id, title, status, priority, dueDate } = task;
    const days = daysBetween(today, dueDate);
    const isOverdue = days < 0;
    if (!isOverdue && (days > DEADLINE_DAYS || !NOT_STARTED.has(status))) {
      return [];
    }
    const started = status === "in_progress" ? "is in progress" : "has not been started";
    const blocked = status === "blocked" ? " and is blocked" : "";
    const base = isOverdue ? 60 + Math.min(-days, 10) * 2 : 45 - days * 5;
    return [
      fit({
        kind: "deadline_at_risk",
        subjectKey: id,
        title: `"${title}" ${dueWords(days)}`,
        reason: `The task is due ${dueDate} and ${started}${blocked}.`,
        evidence: [
          { label: title, detail: `Due ${dueDate}`, href: `/tasks/${id}`, external: false },
        ],
        weight: clampWeight(base + PRIORITY_WEIGHT[priority]),
        // Not the status: accepting moves an inbox task to planned, which must not reopen it.
        facts: { dueDate, overdue: isOverdue ? "yes" : "no" },
      }),
    ];
  });
}

/** Active projects with no activity on them or their tasks for the stale period (ADR-028). */
export function detectInactiveProjects(projects: readonly StaleProjectFact[]): Finding[] {
  return projects.map(({ id, name, idleDays, lastActivityOn }) =>
    fit({
      kind: "inactive_project",
      subjectKey: id,
      title: `"${name}" has had no activity for ${plural(idleDays, "day")}`,
      reason: `Nothing on the project or its tasks has changed since ${lastActivityOn}. Plan a next step, or pause it.`,
      evidence: [
        {
          label: name,
          detail: `Last activity ${lastActivityOn}`,
          href: `/projects/${id}`,
          external: false,
        },
      ],
      weight: clampWeight(25 + Math.min(idleDays - 14, 30)),
      facts: { lastActivityOn },
    }),
  );
}

/** Mail that has waited for a reply for two days or more (the needs-reply rules, ADR-058). */
export function detectUnansweredMail(mail: readonly WaitingMailFact[]): Finding[] {
  return mail
    .filter(({ waitingDays }) => waitingDays >= MAIL_WAIT_DAYS)
    .map(({ threadId, messageId, subject, from, waitingDays }) =>
      fit({
        kind: "unanswered_mail",
        subjectKey: threadId,
        title: `Reply to ${from}`,
        reason: `Their message has waited ${plural(waitingDays, "day")} for a reply.`,
        evidence: [
          {
            label: subject || "(no subject)",
            detail: `From ${from}`,
            href: `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(threadId)}`,
            external: true,
          },
        ],
        weight: clampWeight(35 + Math.min(waitingDays, 10) * 3),
        facts: { messageId },
      }),
    );
}

/** Monitored topics whose latest finished report cites sources the one before it did not. */
export function detectTopicChanges(topics: readonly TopicFact[]): Finding[] {
  return topics
    .filter(({ newSources }) => newSources.length > 0)
    .map(({ topic, latestReportId, previousFinishedOn, newSources }) => {
      const href = `/knowledge/research/${latestReportId}`;
      const linkable = newSources.filter(
        ({ url }) => url.startsWith("https://") && url.length <= HREF_LIMIT,
      );
      const sources = linkable.slice(0, EVIDENCE_LIMIT - 1).map(({ title, url }) => ({
        ...{ label: title || url, detail: url, href: url, external: true },
      }));
      const count = plural(newSources.length, "new source");
      return fit({
        kind: "topic_changed",
        subjectKey: topic.toLowerCase(),
        title: `New on "${topic}"`,
        reason: `The latest check of this topic cites ${count} that the check of ${previousFinishedOn} did not.`,
        evidence: [{ label: `Report: ${topic}`, detail: count, href, external: false }, ...sources],
        weight: clampWeight(30 + Math.min(newSources.length, 5) * 2),
        facts: { latestReportId, sources: newSources.map(({ url }) => url).toSorted() },
      });
    });
}
