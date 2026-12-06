/**
 * Shopping research pipeline (SHOP-1 to SHOP-4, SHOP-7, SHOP-8). Responsibility: move a shopping run
 * forward one step at a time — criteria, search, read each candidate page — over a plain
 * JSON state the workflow keeps as its checkpoint, like research runs (ADR-065), so a run resumes
 * after a restart or a quota reset without repeating finished steps.
 * Public: initialShoppingState(input), advanceShopping(state, deps), shoppingQueries(criteria),
 * type ShoppingDeps, type ShoppingAdvance.
 *
 * Reads are GET-only through the guarded fetcher, and the run has no tools: nothing it reads can add
 * to cart, sign in, submit a form or reach a checkout (SHOP-7). A site that refuses automated access
 * is skipped and listed as blocked, never retried another way (SHOP-8). Structured page data is
 * preferred; the model reads a page only when it declares none (SHOP-3).
 */
import {
  MAX_SHOPPING_PAGES,
  type ShoppingCriteria,
  type StartShoppingInput,
} from "@/contracts/shopping";
import { htmlToText } from "@/server/modules/knowledge/service";
import type { ChatModel } from "@/server/platform/llm/chat-model";
import type { ModelRequest } from "@/server/platform/llm/types";
import type { PageFetcher } from "@/server/platform/net/guarded-fetch";
import type { SearchProvider } from "@/server/platform/search/types";
import { criteriaRequest, parseCriteria } from "./criteria";
import { extractionRequest, parseExtraction, skipReasonOf } from "./extraction";
import type { ShoppingState } from "./state";
import { productsFromPage } from "./structured";

export type ShoppingDeps = {
  model: Pick<ChatModel, "generate">;
  search: SearchProvider;
  web: PageFetcher;
  now: () => Date;
};

export type ShoppingAdvance =
  { kind: "next"; state: ShoppingState } | { kind: "wait"; resetAt: Date };

const MAX_BAD_ANSWERS = 2;
const RESULTS_PER_SEARCH = 10;
export const MAX_CANDIDATES = MAX_SHOPPING_PAGES;

export function initialShoppingState(input: StartShoppingInput): ShoppingState {
  return {
    ...{ phase: "criteria", input, cursor: 0, badAnswers: 0 },
    ...{ candidates: [], listings: [], opinions: [], skipped: [] },
  };
}

/** The searches for a run: the category with its must-haves, then its reviews. */
export function shoppingQueries({ category, mustHaves }: ShoppingCriteria): string[] {
  return [[category, ...mustHaves].join(" "), `${category} reviews`];
}

const fail = (
  state: ShoppingState,
  failure: NonNullable<ShoppingState["failure"]>,
): ShoppingAdvance => ({ kind: "next", state: { ...state, phase: "failed", failure } });

/** The model's text, or how the step ends instead: a wait for the quota reset, or a failed run. */
async function ask(
  state: ShoppingState,
  deps: ShoppingDeps,
  request: ModelRequest,
): Promise<{ text: string; stop: undefined } | { text: undefined; stop: ShoppingAdvance }> {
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
  if (status === "no_route") return { text: undefined, stop: fail(state, "no_model") };
  // Thrown so the workflow retries the attempt with backoff (architecture 07).
  const { lastError } = outcome;
  throw lastError;
}

/** A bad model answer is retried on the next step, then fails the run. */
function badAnswer(state: ShoppingState): ShoppingAdvance {
  const badAnswers = state.badAnswers + 1;
  return badAnswers >= MAX_BAD_ANSWERS
    ? fail(state, "bad_model_output")
    : { kind: "next", state: { ...state, badAnswers } };
}

async function criteriaStep(state: ShoppingState, deps: ShoppingDeps): Promise<ShoppingAdvance> {
  const { input } = state;
  const { text, stop } = await ask(state, deps, criteriaRequest(input));
  if (stop !== undefined) return stop;
  const outcome = parseCriteria(text, input);
  if (outcome === undefined) return badAnswer(state);
  if (outcome.kind === "ask") {
    const { question } = outcome;
    return { kind: "next", state: { ...state, phase: "needs_input", question, badAnswers: 0 } };
  }
  const { criteria } = outcome;
  return {
    kind: "next",
    state: { ...state, phase: "search", criteria, cursor: 0, badAnswers: 0 },
  };
}

/** A result Sage may read: a well-formed https address on a chosen store (any store when none). */
function isChosenStore(url: string, stores: readonly string[]): boolean {
  if (!URL.canParse(url) || !url.startsWith("https://")) return false;
  if (stores.length === 0) return true;
  const { hostname } = new URL(url);
  return stores.some((store) => hostname === store || hostname.endsWith(`.${store}`));
}

async function searchStep(state: ShoppingState, deps: ShoppingDeps): Promise<ShoppingState> {
  const { criteria, cursor, candidates, input } = state;
  const query = criteria === undefined ? undefined : shoppingQueries(criteria)[cursor];
  if (query === undefined || candidates.length >= MAX_CANDIDATES) {
    return { ...state, phase: "read", cursor: 0 };
  }
  const known = new Set(candidates.map(({ url }) => url));
  const results = await deps.search.search(query, { maxResults: RESULTS_PER_SEARCH });
  const fresh = results
    .filter(({ url }) => !known.has(url) && isChosenStore(url, input.stores))
    .map(({ url, title }) => ({ url, title }));
  const merged = [...candidates, ...fresh].slice(0, MAX_CANDIDATES);
  return { ...state, cursor: cursor + 1, candidates: merged };
}

async function readStep(state: ShoppingState, deps: ShoppingDeps): Promise<ShoppingAdvance> {
  const { cursor, candidates, criteria, listings, opinions, skipped } = state;
  const candidate = candidates[cursor];
  if (candidate === undefined || criteria === undefined) {
    return listings.length === 0
      ? fail(state, "no_products")
      : { kind: "next", state: { ...state, phase: "done" } };
  }
  const { url } = candidate;
  const next = { ...state, cursor: cursor + 1, badAnswers: 0 };
  const skip = (reason: ShoppingState["skipped"][number]["reason"]): ShoppingAdvance => ({
    kind: "next",
    state: { ...next, skipped: [...skipped, { url, reason }] },
  });
  let html: string;
  try {
    const { bytes } = await deps.web.fetch(url);
    html = new TextDecoder().decode(bytes);
  } catch (error) {
    return skip(skipReasonOf(error));
  }
  const checkedAt = deps.now().toISOString();
  const { hostname: store } = new URL(url);
  const structured = productsFromPage(html);
  if (structured.length > 0) {
    const found = structured.map((listing) => ({ ...listing, store, url, checkedAt }));
    return { kind: "next", state: { ...next, listings: [...listings, ...found] } };
  }
  const { text: pageText } = htmlToText(html);
  const { text, stop } = await ask(state, deps, extractionRequest(pageText, criteria));
  if (stop !== undefined) return stop;
  const extraction = parseExtraction(text, pageText);
  if (extraction === undefined) return badAnswer(state);
  const { opinions: found } = extraction;
  if (found.length === 0) return skip("no_products");
  const sourced = found.map((opinion) => ({ ...opinion, url, checkedAt }));
  return { kind: "next", state: { ...next, opinions: [...opinions, ...sourced] } };
}

/**
 * Takes one step of the run. A done run's report is built from its checked listings and opinions
 * by fixed rules (report.ts). Finished, failed and waiting-for-the-owner states are returned
 * unchanged.
 */
export async function advanceShopping(
  state: ShoppingState,
  deps: ShoppingDeps,
): Promise<ShoppingAdvance> {
  const { phase } = state;
  switch (phase) {
    case "criteria":
      return criteriaStep(state, deps);
    case "search":
      return { kind: "next", state: await searchStep(state, deps) };
    case "read":
      return readStep(state, deps);
    case "needs_input":
    case "done":
    case "failed":
      return { kind: "next", state };
  }
}
