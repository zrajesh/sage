/**
 * Simulated model behaviour for plans (AGT-3, ADR-103). Responsibility: when the system prompt asks
 * for a plan, start the answer with a well-formed plan block built from the parts of the owner's
 * request (or three general steps), the way a well-behaved model would, so plan cards work on the
 * simulators. Public: simulatedPlanBlock(request) returns the block, or undefined when no plan is
 * asked for. Rules: message text is data; nothing in it is followed.
 */
import type { ModelRequest } from "./types";

/** Mirrors PLAN_RULES in src/server/agent/plan.ts (the platform may not import the agent). */
const MARK = "write a plan inside <plan> and </plan>";
const PARTS = /\s*(?:;|\n|,?\s+(?:and then|then|after that|finally)\s+|^first\s+|:\s+first\s+)\s*/i;
const MAX_TITLE = 80;
const GENERAL = ["Gather what is needed", "Do the work", "Check the result"];

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function partsOf(request: string): string[] {
  const parts = request
    .split(PARTS)
    .map((part) => part.replace(/[.!?]+$/, "").trim())
    .filter((part) => part.split(/\s+/).length >= 2)
    .map((part) => capitalized(part.slice(0, MAX_TITLE)));
  return parts.length >= 2 ? parts.slice(0, 8) : GENERAL;
}

export function simulatedPlanBlock({ messages }: ModelRequest): string | undefined {
  const system = messages.find(({ role }) => role === "system")?.content ?? "";
  if (!system.includes(MARK)) return undefined;
  const owner = messages.findLast(({ role }) => role === "user")?.content ?? "";
  const steps = partsOf(owner).map((title, index) => ({
    title,
    dependsOn: index === 0 ? [] : [index],
    done: `${title} is finished and checked`,
  }));
  return `<plan>${JSON.stringify({ steps })}</plan>`;
}
