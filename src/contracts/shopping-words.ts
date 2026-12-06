/**
 * Shopping wording shared by the Knowledge report and the comparison page (SHOP-4, SHOP-5), so both
 * say the same thing. Public: formatPrice(price), warningText(warning).
 */
import type { ReviewWarning } from "./shopping";

/** "₹8,499": Indian grouping for every currency, since the owner's region is India by default. */
export function formatPrice({ amount, currency }: { amount: number; currency: string }): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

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
