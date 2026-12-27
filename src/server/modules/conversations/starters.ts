/**
 * Suggestions for an empty chat (design 04 section 5, ADR-177). Responsibility: four short
 * prompts drawn from the owner's tasks due today or earlier (highest priority first) and their
 * most recently updated open projects, topped up with fixed prompts. Titles are quoted and cut
 * short; nothing is sent until the owner picks a suggestion. A picked starter is sent as the
 * owner's message, but a title may have been written by the model or taken from outside content
 * (a chat tool call in a reply that read documents, an accepted suggestion), so a starter whose
 * prompt would ask for an acting tool or carry a web address is never offered (ADR-089, ADR-171,
 * ADR-188): picking a chip must not grant what the owner did not write.
 * Public: chatStarters, STARTER_COUNT, type ChatStarter. Takes a transaction from withOwner().
 */
import type { Tx } from "@/server/platform/db/tx";
import { ownerToday } from "@/server/modules/access/service";
import { openProjectNames } from "@/server/modules/projects/service";
import { requestedActs } from "@/server/modules/sandbox/service";
import { pressingDueTasks } from "@/server/modules/tasks/service";
import { ownerUrlsOf } from "@/server/modules/tools/service";

export type ChatStarter = { label: string; prompt: string };

export const STARTER_COUNT = 4;

/** Each source gives at most two, so tasks and projects both show when both exist. */
const PER_SOURCE = 2;
const TITLE_CHARS = 60;
/** Due tasks read before the safety filter, so a refused title leaves room for the next one. */
const TASK_CANDIDATES = 6;

const FALLBACKS: ChatStarter[] = [
  { label: "Plan my day", prompt: "Help me plan my day." },
  { label: "What's due this week?", prompt: "What do I have due this week?" },
  { label: "Start a project", prompt: "Help me set up a new project with its first tasks." },
  { label: "Draft a message", prompt: "Help me draft a short, friendly message." },
];

/** One line, at most TITLE_CHARS characters, with an ellipsis when cut. */
function shortTitle(title: string): string {
  const line = title.replace(/\s+/g, " ").trim();
  return line.length <= TITLE_CHARS ? line : `${line.slice(0, TITLE_CHARS - 1).trimEnd()}…`;
}

function taskStarter(title: string): ChatStarter {
  const name = shortTitle(title);
  return { label: `Work on "${name}"`, prompt: `Help me make progress on my task "${name}".` };
}

function projectStarter(projectName: string): ChatStarter {
  const name = shortTitle(projectName);
  return {
    label: `Where is ${name}?`,
    prompt: `What is the status of my project "${name}", and what needs attention next?`,
  };
}

/** True when sending the prompt as the owner's message grants no acting tool and no address. */
export function grantsNothing({ prompt }: ChatStarter): boolean {
  return requestedActs(prompt).length === 0 && ownerUrlsOf([prompt]).length === 0;
}

/** Safe starters with distinct labels (two tasks may share a title), at most PER_SOURCE. */
function pick(starters: ChatStarter[], taken: Set<string>): ChatStarter[] {
  const picked: ChatStarter[] = [];
  for (const starter of starters) {
    if (picked.length === PER_SOURCE) break;
    if (!grantsNothing(starter) || taken.has(starter.label)) continue;
    taken.add(starter.label);
    picked.push(starter);
  }
  return picked;
}

export async function chatStarters(tx: Tx): Promise<ChatStarter[]> {
  const today = await ownerToday(tx);
  const taskTitles = (await pressingDueTasks(tx, { date: today, limit: TASK_CANDIDATES })).map(
    ({ title }) => title,
  );
  const projectNames = await openProjectNames(tx);
  const named = (titles: string[]) => titles.filter((title) => title.trim() !== "");
  const taken = new Set<string>();
  const tasks = pick(named(taskTitles).map(taskStarter), taken);
  const projects = pick(named(projectNames).map(projectStarter), taken);
  const fill = FALLBACKS.filter(({ label }) => !taken.has(label));
  return [...tasks, ...projects, ...fill].slice(0, STARTER_COUNT);
}
