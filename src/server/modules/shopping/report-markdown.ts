/**
 * The finished shopping report as a Markdown document for Knowledge (SHOP-5, SHOP-6, SHOP-8).
 * Responsibility: lay out the recommendation with its reasons, a comparison table, each product's
 * store listings and quoted pros and cons, and the sites that were not read, every price and claim
 * naming its source and when it was checked. Public: shoppingMarkdown(input), shoppingFileName(request).
 * Rules: page-derived text is folded onto one line (it can never start a heading or a block) and
 * cannot break a table cell; Knowledge shows document text as text only, never as HTML or links.
 */
import type { ComparedProduct, ReviewWarning, ShoppingReport } from "@/contracts/shopping";
import { formatPrice } from "./report";

/** One line of text that cannot read as a heading or end a table cell. */
function plain(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^#+\s*/, "")
    .replace(/\|/g, "/");
}

const checked = (iso: string) => `checked ${iso.slice(0, 16).replace("T", " ")} UTC`;

const SKIP_WORDS: Readonly<Record<ShoppingReport["skipped"][number]["reason"], string>> = {
  blocked: "the site refuses automated access, so it was skipped",
  unavailable: "the page could not be loaded",
  refused: "the address is not allowed",
  no_products: "no product details or review opinions were found",
};

export function warningText(warning: ReviewWarning): string {
  const { kind } = warning;
  switch (kind) {
    case "few_reviews": {
      const { reviews } = warning;
      return `only ${String(reviews)} reviews`;
    }
    case "ratings_disagree": {
      const { low, high } = warning;
      return `store ratings disagree (${String(low)} to ${String(high)})`;
    }
    case "review_burst": {
      const { share, days } = warning;
      return `${String(Math.round(share * 100))}% of dated reviews within ${String(days)} days`;
    }
  }
}

function tableRow(product: ComparedProduct): string {
  const { name, lowestPrice, rating, reviewCount, isInStock, isWithinBudget, warnings } = product;
  const cells = [
    plain(name),
    lowestPrice === null
      ? "not stated"
      : `${formatPrice(lowestPrice)} (${plain(lowestPrice.store)})`,
    rating === null ? "not stated" : `${String(rating)} / 5`,
    reviewCount.toLocaleString("en-IN"),
    isInStock ? "yes" : "no",
    isWithinBudget === null ? "n/a" : isWithinBudget ? "yes" : "no",
    warnings.length === 0 ? "none" : warnings.map(warningText).join("; "),
  ];
  return `| ${cells.join(" | ")} |`;
}

function productLines(product: ComparedProduct): string[] {
  const { name, listings, pros, cons, specs } = product;
  const opinion =
    (label: string) =>
    ({ text, quote, url, checkedAt }: ComparedProduct["pros"][number]) =>
      `- ${label}: ${plain(text)}: “${plain(quote)}” (${plain(url)}, ${checked(checkedAt)})`;
  return [
    `### ${plain(name)}`,
    "",
    ...listings.map(({ store, url, price, rating, checkedAt }) => {
      const priceText = price === null ? "price not stated" : formatPrice(price);
      const ratingText = rating === null ? "" : `, rated ${String(rating)} / 5`;
      return `- ${plain(store)}: ${priceText}${ratingText} (${plain(url)}, ${checked(checkedAt)})`;
    }),
    ...Object.entries(specs).map(([key, value]) => `- ${plain(key)}: ${plain(value)}`),
    ...pros.map(opinion("Pro")),
    ...cons.map(opinion("Con")),
    "",
  ];
}

export function shoppingMarkdown(input: { request: string; report: ShoppingReport }): string {
  const { request, report } = input;
  const { criteria, recommendation, noRecommendation, products, skipped } = report;
  const { category, budget, mustHaves } = criteria;
  const { key: chosen, reasons = [] } = recommendation ?? {};
  const recommended = products.find(({ key }) => key === chosen);
  const budgetText = budget === null ? "not set" : formatPrice({ ...budget, amount: budget.max });
  return [
    `# Shopping research: ${plain(request)}`,
    "",
    `Looking for: ${plain(category)}; budget ${budgetText}; must-haves ${mustHaves.length === 0 ? "none" : mustHaves.map(plain).join(", ")}.`,
    "Sage compares and never buys: open a store page to buy it yourself.",
    "",
    "## Recommendation",
    "",
    ...(recommended === undefined
      ? [plain(noRecommendation ?? "No recommendation.")]
      : [`**${plain(recommended.name)}**`, "", ...reasons.map((reason) => `- ${plain(reason)}`)]),
    "",
    "## Comparison",
    "",
    "| Product | Lowest price | Rating | Reviews | In stock | Within budget | Review warnings |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...products.map(tableRow),
    "",
    "## Products and sources",
    "",
    ...products.flatMap(productLines),
    "## Not read",
    "",
    ...(skipped.length === 0
      ? ["Every page found was read."]
      : skipped.map(({ url, reason }) => `- ${plain(url)}: ${SKIP_WORDS[reason]}`)),
    "",
  ].join("\n");
}

/** A file name for the saved report, from the request. */
export function shoppingFileName(request: string): string {
  const slug = request
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `shopping-${slug || "report"}.md`;
}
