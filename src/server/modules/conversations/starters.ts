/**
 * Suggestions for an empty chat (design 04 section 5, ADR-177). Responsibility: four short
 * prompts drawn from the owner's tasks due today or earlier (highest priority first) and their
 * most recently updated open projects, topped up with fixed prompts. A title is the owner's own
 * record, quoted and cut short; nothing is sent until the owner picks a suggestion.
 * Public: chatStarters, STARTER_COUNT, type ChatStarter. Takes a transaction from withOwner().
 */
import type { Tx } from "@/server/platform/db/tx";
import { ownerToday } from "@/server/modules/access/service";
import { openProjectNames } from "@/server/modules/projects/service";
import { pressingDueTasks } from "@/server/modules/tasks/service";

export type ChatStarter = { label: string; prompt: string };

export const STARTER_COUNT = 4;

/** Each source gives at most two, so tasks and projects both show when both exist. */
const PER_SOURCE = 2;
const TITLE_CHARS = 60;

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

export async function chatStarters(tx: Tx): Promise<ChatStarter[]> {
  const today = await ownerToday(tx);
  const tasks = (await pressingDueTasks(tx, { date: today, limit: PER_SOURCE }))
    .filter(({ title }) => title.trim() !== "")
    .map(({ title }) => taskStarter(title));
  const projects = (await openProjectNames(tx))
    .filter((name) => name.trim() !== "")
    .slice(0, PER_SOURCE)
    .map(projectStarter);
  const drawn = [...tasks, ...projects];
  const labels = new Set(drawn.map(({ label }) => label));
  const fill = FALLBACKS.filter(({ label }) => !labels.has(label));
  return [...drawn, ...fill].slice(0, STARTER_COUNT);
}
