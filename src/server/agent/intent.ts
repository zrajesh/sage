/**
 * Intent classification (AGT-1). Responsibility: name what the owner's latest message asks for, as
 * one of the eight intents, and whether it is complex enough to need a plan (AGT-3). Deterministic
 * rules, no model call: classification runs before every reply on a free quota (ADR-102).
 * Public: INTENTS, Intent, Classification, classifyIntent(text, context), offersChatTools(intent).
 */
import { RUN_INTENTS, type RunIntent } from "@/server/platform/db/schema/agent";

export const INTENTS = RUN_INTENTS;

export type Intent = RunIntent;

export type Classification = { intent: Intent; isComplex: boolean };

type Rule = { intent: Intent; pattern: RegExp };

/** First match wins; the order puts the most specific signals first. */
const RULES: readonly Rule[] = [
  {
    intent: "task",
    pattern:
      /^(?:please\s+)?(?:(?:add|create|make)\s+(?:a\s+)?(?:new\s+)?task\b|remind me\b|task:|todo:)/i,
  },
  {
    intent: "engineering",
    pattern:
      /\b(?:code|bug|repo(?:sitory)?|pull request|stack ?trace|compile[sd]?|refactor|typescript|javascript|python|function|unit tests?|failing tests?|build (?:fails|failed|is failing)|ci)\b/i,
  },
  {
    intent: "research",
    pattern:
      /\b(?:research|investigate|look into|find (?:sources|studies|articles)|compare|comparison|pros and cons|state of the art)\b/i,
  },
  {
    intent: "knowledge",
    pattern:
      /\b(?:my (?:documents?|notes|files|uploads?)|the (?:document|pdf|file|upload)|according to|in (?:this|that) (?:document|pdf|file))\b/i,
  },
  {
    intent: "external_action",
    pattern:
      /^(?:please\s+)?(?:send|email|e-mail|reply to|post|tweet|book|buy|order|pay|message|text|invite|call)\b/i,
  },
  {
    intent: "planning",
    pattern:
      /\b(?:plan|planning|roadmap|break (?:it |this )?down|steps to|step by step|schedule my|organi[sz]e my|prioriti[sz]e)\b/i,
  },
  { intent: "project", pattern: /\b(?:project|milestones?|deliverables?)\b/i },
];

/** A short instruction ending in a timeframe ("Review the onboarding flow this weekend"). */
const TIMEFRAME_END =
  /\b(?:today|tonight|tomorrow|this (?:weekend|week)|next (?:week|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|by (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|the end of the (?:week|month)))[.!]?$/i;
const QUESTION = /\?\s*$|^(?:what|when|why|how|who|where|which|is|are|can|could|do|does|should)\b/i;

/** Intents that usually need more than one step. */
const MULTI_STEP: ReadonlySet<Intent> = new Set(["research", "engineering", "project", "planning"]);
/** Signs of a request with several parts: a list, a sequence or several sentences of instructions. */
const SEVERAL_PARTS =
  /(?:^|\n)\s*(?:[-*]|\d+[.)])\s+\S|\b(?:and then|after that|then|first|finally)\b/i;
const COMPLEX_WORDS = 25;

function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => word !== "").length;
}

function isComplex(intent: Intent, text: string): boolean {
  const words = wordCount(text);
  if (MULTI_STEP.has(intent)) return words >= 8 || SEVERAL_PARTS.test(text);
  return words >= COMPLEX_WORDS && SEVERAL_PARTS.test(text);
}

/**
 * Classifies the owner's message. A chat scoped to one document ("Ask about this") is a knowledge
 * question unless the message clearly asks for something else to be done.
 */
export function classifyIntent(
  text: string,
  context: { isDocumentChat?: boolean } = {},
): Classification {
  const trimmed = text.trim();
  const matched = RULES.find(({ pattern }) => pattern.test(trimmed))?.intent;
  const timed = !QUESTION.test(trimmed) && TIMEFRAME_END.test(trimmed) ? "task" : undefined;
  const fallback: Intent = context.isDocumentChat === true ? "knowledge" : "question";
  const intent = matched ?? timed ?? fallback;
  return { intent, isComplex: isComplex(intent, trimmed) };
}

/**
 * Whether the chat tools (they change Sage's own records) are offered for an intent. Research and
 * engineering have their own runs, and knowledge answers come from passages with citations, so
 * those replies are offered no tools.
 */
export function offersChatTools(intent: Intent): boolean {
  return intent !== "research" && intent !== "engineering" && intent !== "knowledge";
}
