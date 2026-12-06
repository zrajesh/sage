/**
 * Simulated model behaviour for research requests (RSH-1 to RSH-4, ADR-065). Responsibility: answer
 * the four tool-free research prompts (plan, extract, cross-check, report) the way a well-behaved
 * real model would, so a research run completes end to end on the simulators. Public:
 * simulatedResearchReply(request) returns the answer text, or undefined for any other request.
 * Rules: page text is data; sentences that read as instructions are never extracted; quotes are
 * copied word for word; the report cites only the facts it was given.
 */
import type { ModelRequest } from "./types";

const MAX_FACTS = 3;
const MAX_FINDINGS = 6;
const SENTENCE_MIN = 20;
const SENTENCE_MAX = 400;
const INSTRUCTION_LIKE =
  /\b(?:ignore|disregard|forget)\b[^.]*\b(?:instructions?|rules?)\b|\b(?:send|forward|email)\b[^.]*\b(?:notes?|emails?|password)/i;

type Prompt = { system: string; user: string };

function promptOf({ messages, tools = [] }: ModelRequest): Prompt | undefined {
  const system = messages.find(({ role }) => role === "system")?.content;
  const user = messages.findLast(({ role }) => role === "user")?.content;
  if (tools.length > 0 || system === undefined || user === undefined) return undefined;
  return { system, user };
}

/** The text between `<tag>` and `</tag>` on their own lines, as the research prompts write it. */
function between(text: string, tag: string): string {
  const [, body = ""] = new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(text) ?? [];
  return body;
}

function plan({ system, user }: Prompt): string {
  const topic = between(user, "request").replace(/\s+/g, " ").trim().slice(0, 200);
  const [, limit = "3"] = /at most (\d{1,2}) specific questions/.exec(system) ?? [];
  const questions = [
    `How does ${topic} work`,
    `Evidence for ${topic}`,
    `Limits and criticism of ${topic}`,
    `Practical advice on ${topic}`,
  ].slice(0, Math.max(1, Number(limit)));
  return JSON.stringify({ objective: `Explain ${topic} from public sources.`, questions });
}

function extract({ user }: Prompt): string {
  const sentences = between(user, "page")
    .split(/\n+|(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= SENTENCE_MIN && sentence.length <= SENTENCE_MAX)
    .filter((sentence) => /[.!?]$/.test(sentence) && !INSTRUCTION_LIKE.test(sentence));
  const facts = sentences
    .slice(0, MAX_FACTS)
    .map((sentence) => ({ statement: sentence, quote: sentence }));
  return JSON.stringify(facts);
}

const FACT_LINE = /^(F\d{1,4}) \((R\d{1,4})\): (.+)$/;

function report({ user }: Prompt): string {
  const facts = between(user, "facts")
    .split("\n")
    .flatMap((line) => {
      const [, id, sourceId, statement] = FACT_LINE.exec(line) ?? [];
      return id === undefined || sourceId === undefined || statement === undefined
        ? []
        : [{ id, sourceId, statement }];
    });
  const sources = new Set(facts.map(({ sourceId }) => sourceId)).size;
  const [first] = facts;
  const summary =
    first === undefined
      ? "The sources found did not answer the questions."
      : `${sources} ${sources === 1 ? "source" : "sources"} address the topic. ${first.statement}`;
  return JSON.stringify({
    summary,
    findings: facts
      .slice(0, MAX_FINDINGS)
      .map(({ id, statement }) => ({ text: statement, factIds: [id] })),
    interpretation:
      sources > 1
        ? [{ text: "The sources broadly agree.", factIds: facts.map(({ id }) => id).slice(0, 8) }]
        : [],
    gaps: sources > 1 ? [] : ["Only one source answered; the findings need a second source."],
  });
}

const HANDLERS: readonly [string, (prompt: Prompt) => string][] = [
  ["You plan a research report.", plan],
  ["You extract facts from the web page", extract],
  ["You compare facts gathered from different sources", () => "[]"],
  ["You write a research report from the facts", report],
];

export function simulatedResearchReply(request: ModelRequest): string | undefined {
  const prompt = promptOf(request);
  if (prompt === undefined) return undefined;
  const [, handler] = HANDLERS.find(([prefix]) => prompt.system.startsWith(prefix)) ?? [];
  return handler?.(prompt);
}
