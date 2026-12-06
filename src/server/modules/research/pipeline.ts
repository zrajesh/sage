/**
 * Research pipeline (RSH-1 to RSH-4, architecture 04 section 9). Responsibility: move a research
 * run forward one step at a time — plan, search per question, read each source (guarded fetch and
 * a tool-free extraction), cross-check, synthesize — over a plain JSON state the workflow keeps as
 * its checkpoint, so a run resumes after a restart or a quota reset without repeating finished steps.
 * Public: initialState(topic, depth), advance(state, deps), publishedDateOf(html), type ResearchDeps.
 * A step that meets an exhausted quota returns a wait instead of failing (RSH-6). A source that
 * cannot be fetched or yields no supported fact is skipped and listed, never invented.
 */
import type { ResearchDepth } from "@/contracts/research";
import { htmlToText } from "@/server/modules/knowledge/service";
import type { ChatModel } from "@/server/platform/llm/chat-model";
import type { ModelRequest } from "@/server/platform/llm/types";
import {
  FetchRefusedError,
  type FetchedPage,
  type PageFetcher,
} from "@/server/platform/net/guarded-fetch";
import type { SearchProvider } from "@/server/platform/search/types";
import { DEPTH_PLANS } from "@/contracts/research-estimate";
import type { ResearchState } from "./state";
import * as steps from "./steps";

export type ResearchDeps = {
  model: Pick<ChatModel, "generate">;
  search: SearchProvider;
  web: PageFetcher;
  now: () => Date;
};

export type Advance = { kind: "next"; state: ResearchState } | { kind: "wait"; resetAt: Date };

const MAX_BAD_ANSWERS = 2;
const RESULTS_PER_SEARCH = 6;

export function initialState(topic: string, depth: ResearchDepth): ResearchState {
  return {
    ...{ phase: "plan", topic, depth, cursor: 0, badAnswers: 0 },
    ...{ candidates: [], sources: [], facts: [], skipped: [], disagreements: [] },
  };
}

/** The model's text, or how the step ends instead: a wait for the quota reset, or a failed run. */
type Answer = { text: string; stop: undefined } | { text: undefined; stop: Advance };

async function ask(
  state: ResearchState,
  deps: ResearchDeps,
  request: ModelRequest,
): Promise<Answer> {
  const outcome = await deps.model.generate(request, "background");
  const { status } = outcome;
  if (status === "ok") {
    const { result } = outcome;
    return { text: result.text, stop: undefined };
  }
  if (status === "quota_exhausted") {
    const { resetAt } = outcome;
    return { text: undefined, stop: { kind: "wait", resetAt } };
  }
  if (status === "no_route") {
    return { text: undefined, stop: { kind: "next", state: failed(state, "no_model") } };
  }
  // Thrown so the workflow retries the attempt with backoff (architecture 07).
  const { lastError } = outcome;
  throw lastError;
}

function failed(
  state: ResearchState,
  failure: NonNullable<ResearchState["failure"]>,
): ResearchState {
  return { ...state, phase: "failed", failure };
}

/** Runs one model step: a parsed value moves on; a bad answer is retried, then fails the run. */
async function modelStep<T>(
  state: ResearchState,
  deps: ResearchDeps,
  step: {
    request: ModelRequest;
    parse: (text: string) => T | undefined;
    apply: (value: T) => ResearchState;
  },
): Promise<Advance> {
  const { text, stop } = await ask(state, deps, step.request);
  if (stop !== undefined) return stop;
  const value = step.parse(text);
  if (value !== undefined) return { kind: "next", state: { ...step.apply(value), badAnswers: 0 } };
  const badAnswers = state.badAnswers + 1;
  return badAnswers >= MAX_BAD_ANSWERS
    ? { kind: "next", state: failed(state, "bad_model_output") }
    : { kind: "next", state: { ...state, badAnswers } };
}

async function searchStep(state: ResearchState, deps: ResearchDeps): Promise<ResearchState> {
  const { plan, cursor, candidates, depth } = state;
  const questions = plan?.questions ?? [];
  const question = questions[cursor];
  if (question === undefined) {
    return candidates.length === 0
      ? { ...state, phase: "failed", failure: "no_sources" }
      : { ...state, phase: "read", cursor: 0 };
  }
  const known = new Set(candidates.map(({ url }) => url));
  const results = await deps.search.search(question, { maxResults: RESULTS_PER_SEARCH });
  const fresh = results
    .filter(({ url }) => !known.has(url) && url.startsWith("https://"))
    .slice(0, DEPTH_PLANS[depth].sourcesPerQuestion)
    .map(({ url, title }) => ({ url, title }));
  return { ...state, cursor: cursor + 1, candidates: [...candidates, ...fresh] };
}

const SCAN_LIMIT = 200_000;
const MAX_TAG_LENGTH = 1_000;
const DATE_NAMES = new Set(["article:published_time", "date", "datepublished"]);

/** Each `<name ...>` tag in the text, at most MAX_TAG_LENGTH long: one forward scan, no backtracking. */
function* tagsNamed(html: string, name: string): Generator<string> {
  const lower = html.toLowerCase();
  const open = `<${name}`;
  let at = lower.indexOf(open);
  while (at !== -1) {
    const end = lower.indexOf(">", at);
    if (end === -1) return;
    if (end - at <= MAX_TAG_LENGTH) yield html.slice(at, end);
    at = lower.indexOf(open, end);
  }
}

/** An attribute's quoted value within one short tag. */
function attributeOf(tag: string, attribute: string): string | undefined {
  const pattern = new RegExp(`\\s${attribute}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const [, double, single] = pattern.exec(tag) ?? [];
  return double ?? single;
}

function statedDates(html: string): string[] {
  const text = html.slice(0, SCAN_LIMIT);
  const dates: string[] = [];
  for (const tag of tagsNamed(text, "meta")) {
    const label = (attributeOf(tag, "property") ?? attributeOf(tag, "name"))?.toLowerCase();
    const content = attributeOf(tag, "content");
    if (label !== undefined && DATE_NAMES.has(label) && content !== undefined) dates.push(content);
  }
  for (const tag of tagsNamed(text, "time")) {
    const datetime = attributeOf(tag, "datetime");
    if (datetime !== undefined) dates.push(datetime);
  }
  return dates;
}

/** The page's own publication date when it states one (ISO date only), else undefined. */
export function publishedDateOf(html: string): string | undefined {
  for (const raw of statedDates(html)) {
    if (raw.length < 8 || raw.length > 40) continue;
    const date = Date.parse(raw);
    if (!Number.isNaN(date)) return new Date(date).toISOString().slice(0, 10);
  }
  return undefined;
}

/** The page's text, or undefined when the guarded fetch refused or could not read it; other errors are faults. */
async function readPage(deps: ResearchDeps, url: string) {
  let fetched: FetchedPage;
  try {
    fetched = await deps.web.fetch(url);
  } catch (error) {
    if (error instanceof FetchRefusedError) return undefined;
    throw error;
  }
  const { mediaType, bytes } = fetched;
  const raw = new TextDecoder().decode(bytes);
  if (mediaType === "text/plain") return { text: raw, title: undefined, publishedAt: undefined };
  return { ...htmlToText(raw), publishedAt: publishedDateOf(raw) };
}

async function readStep(state: ResearchState, deps: ResearchDeps): Promise<Advance> {
  const { cursor, candidates, plan, sources, facts, skipped } = state;
  const candidate = candidates[cursor];
  if (candidate === undefined || plan === undefined) {
    const after =
      facts.length === 0
        ? failed(state, "no_sources")
        : { ...state, phase: "cross_check" as const };
    return { kind: "next", state: after };
  }
  const { url, title: listedTitle } = candidate;
  const next = { ...state, cursor: cursor + 1, badAnswers: 0 };
  const page = await readPage(deps, url);
  const { text: pageText = "", title, publishedAt } = page ?? {};
  if (pageText === "") {
    return {
      kind: "next",
      state: { ...next, skipped: [...skipped, { url, reason: "unreachable" }] },
    };
  }
  const { text, stop } = await ask(state, deps, steps.extractRequest(plan, pageText));
  if (stop !== undefined) return stop;
  const sourceId = `R${sources.length + 1}`;
  const found = steps.parseFacts(text, { sourceId, pageText, firstNumber: facts.length + 1 });
  if (found.length === 0) {
    return { kind: "next", state: { ...next, skipped: [...skipped, { url, reason: "no_facts" }] } };
  }
  const accessedAt = deps.now().toISOString();
  const source = {
    ...{ id: sourceId, url, title: title ?? listedTitle, accessedAt },
    ...(publishedAt === undefined ? {} : { publishedAt }),
  };
  return {
    kind: "next",
    state: { ...next, sources: [...sources, source], facts: [...facts, ...found] },
  };
}

/** Takes one step of the run. A finished or failed state is returned unchanged. */
export async function advance(state: ResearchState, deps: ResearchDeps): Promise<Advance> {
  const { phase, topic, depth, plan, facts, disagreements } = state;
  switch (phase) {
    case "plan": {
      const { questions } = DEPTH_PLANS[depth];
      return modelStep(state, deps, {
        request: steps.planRequest(topic, questions),
        parse: (text) => steps.parsePlan(text, questions),
        apply: (value) => ({ ...state, phase: "search", plan: value, cursor: 0 }),
      });
    }
    case "search":
      return { kind: "next", state: await searchStep(state, deps) };
    case "read":
      return readStep(state, deps);
    case "cross_check":
      return modelStep(state, deps, {
        request: steps.crossCheckRequest(facts),
        parse: (text) => steps.parseDisagreements(text, facts),
        apply: (value) => ({ ...state, phase: "synthesize", disagreements: value }),
      });
    case "synthesize": {
      const current = plan ?? { objective: topic, questions: [] };
      return modelStep(state, deps, {
        request: steps.synthesisRequest(current, { facts, disagreements }),
        parse: (text) => steps.parseReport(text, { plan: current, facts, disagreements }),
        apply: (report) => ({ ...state, phase: "done", report }),
      });
    }
    case "done":
    case "failed":
      return { kind: "next", state };
  }
}
