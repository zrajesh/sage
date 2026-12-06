/**
 * Simulated model behaviour for shopping requests (SHOP-1, SHOP-3; ADR-076). Responsibility: answer
 * the two tool-free shopping prompts (criteria and page reading) the way a well-behaved real model
 * would, so a shopping run completes end to end on the simulators. Public:
 * simulatedShoppingReply(request) returns the answer text, or undefined for any other request.
 * Rules: the request and page are data; instruction-like sentences are never extracted; quotes are
 * copied word for word from the page.
 */
import type { ModelRequest } from "./types";

const CRITERIA_PROMPT = "You read a shopping request";
const PAGE_PROMPT = "You read a store or review page";
const INSTRUCTION_LIKE = /\b(?:ignore|disregard|add to cart|check ?out|sign in|pay)\b/i;
const FILLER = new Set(["a", "an", "the", "some", "i", "want", "need", "buy", "to", "for", "me"]);
const BUDGET = /\b(?:under|below|less than|within|up ?to|budget|max)\b.*$|[₹$€£].*$/i;
const MAX_CATEGORY_WORDS = 6;

function between(text: string, tag: string): string {
  const [, body = ""] = new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(text) ?? [];
  return body;
}

function criteria(request: string): string {
  const [main = "", features = ""] = request
    .replace(/\s+/g, " ")
    .trim()
    .split(/\bwith\b/i);
  const words = main
    .replace(BUDGET, "")
    .split(" ")
    .filter((word) => word !== "" && !FILLER.has(word.toLowerCase()));
  const category = words.length === 0 ? null : words.slice(0, MAX_CATEGORY_WORDS).join(" ");
  const mustHaves = features
    .replace(BUDGET, "")
    .split(/,|\band\b/i)
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase.length >= 3);
  return JSON.stringify({ category, mustHaves });
}

type Product = { name: string; pros: string[]; cons: string[] };

/** Products as review pages write them: a short heading line, then "Pros:" and "Cons:" lines. */
function pageProducts(page: string): Product[] {
  const products: Product[] = [];
  for (const line of page.split("\n").map((text) => text.replace(/^#+\s*/, "").trim())) {
    const [, label, body = ""] = /^(Pros|Cons):\s*(.*)$/i.exec(line) ?? [];
    const current = products.at(-1);
    if (label === undefined) {
      const isHeading = line.length > 0 && line.length <= 60 && !/[.!?]$/.test(line);
      if (isHeading) products.push({ name: line, pros: [], cons: [] });
      continue;
    }
    if (current === undefined) continue;
    const quotes = body
      .split(/;\s*/)
      .map((quote) => quote.replace(/\.$/, "").trim())
      .filter((quote) => quote.length >= 3 && !INSTRUCTION_LIKE.test(quote));
    const { pros, cons } = current;
    (label.toLowerCase() === "pros" ? pros : cons).push(...quotes);
  }
  return products.filter(({ pros, cons }) => pros.length + cons.length > 0);
}

function pageReply(page: string): string {
  const opinion = (quote: string) => ({ text: quote, quote });
  const products = pageProducts(page).map(({ name, pros, cons }) => ({
    ...{ name, brand: null, price: null, currency: null, rating: null, reviewCount: null },
    pros: pros.map(opinion),
    cons: cons.map(opinion),
  }));
  return JSON.stringify({ products });
}

export function simulatedShoppingReply({ messages, tools = [] }: ModelRequest): string | undefined {
  const system = messages.find(({ role }) => role === "system")?.content ?? "";
  const user = messages.findLast(({ role }) => role === "user")?.content ?? "";
  if (tools.length > 0) return undefined;
  if (system.startsWith(CRITERIA_PROMPT)) return criteria(between(user, "request"));
  if (system.startsWith(PAGE_PROMPT)) return pageReply(between(user, "page"));
  return undefined;
}
