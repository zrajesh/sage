"use client";
/**
 * Shopping comparison (design 04, section 13a; SHOP-4, SHOP-5, SHOP-7). Responsibility: the
 * recommendation card with its reasons, a comparison table on wide screens and product cards on
 * phones, review warning badges, and each product's store listings, pros and cons, every value
 * linked to the page it came from with the time it was checked. "Open product page" opens the store
 * in a new tab: Sage never buys. "Watch price" sits beside it (`watchSlot`). Public: ShoppingReportView.
 */
import { useId, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { SourceChip } from "@/components/ui/source-chip";
import { Card } from "@/components/ui/surface";
import type { ComparedProduct, ShoppingReport } from "@/contracts/shopping";
import { formatPrice, warningText } from "@/contracts/shopping-words";
import { availabilityText, checkedText } from "./format";

const SKIP_TEXT: Readonly<Record<ShoppingReport["skipped"][number]["reason"], string>> = {
  blocked: "Refuses automated access, skipped",
  unavailable: "Could not be loaded",
  refused: "Address not allowed",
  no_products: "No product details found",
};

const hostOf = (url: string) => new URL(url).hostname;

function priceText({ lowestPrice }: ComparedProduct): string {
  return lowestPrice === null ? "Price not stated" : formatPrice(lowestPrice);
}

function ratingText({ rating, reviewCount }: ComparedProduct): string {
  const reviews = `${reviewCount.toLocaleString("en-IN")} review${reviewCount === 1 ? "" : "s"}`;
  return rating === null ? reviews : `${String(rating)} / 5 · ${reviews}`;
}

function OpenProductPage({ product }: { product: ComparedProduct }) {
  const { lowestPrice, listings, name } = product;
  const url = lowestPrice?.url ?? listings[0]?.url;
  if (url === undefined) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open product page for ${name} (opens the store in a new tab)`}
      className="inline-flex h-8 items-center rounded-sm px-2 text-sm font-medium text-accent hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:h-[44px]"
    >
      Open product page
    </a>
  );
}

function Warnings({ product }: { product: ComparedProduct }) {
  const { warnings } = product;
  if (warnings.length === 0) return null;
  return (
    <ul aria-label="Review warnings" className="flex flex-wrap gap-1">
      {warnings.map((warning) => (
        <li key={warning.kind}>
          <Badge tone="warning">{warningText(warning)}</Badge>
        </li>
      ))}
    </ul>
  );
}

function Listings({ product }: { product: ComparedProduct }) {
  const { listings } = product;
  return (
    <ul aria-label="Store prices" className="flex flex-col gap-1 text-sm">
      {listings.map(({ store, url, price, availability, checkedAt }) => (
        <li key={url} className="flex flex-wrap items-center gap-x-2">
          <span>{price === null ? "Price not stated" : formatPrice(price)}</span>
          <span className="text-muted">{availabilityText(availability)}</span>
          <SourceChip kind="page" title={store} href={url} detail={checkedText(checkedAt)} />
        </li>
      ))}
    </ul>
  );
}

function Opinions({ product }: { product: ComparedProduct }) {
  const { pros, cons } = product;
  const rows = [
    ...pros.map((opinion) => ({ ...opinion, label: "Pro" })),
    ...cons.map((opinion) => ({ ...opinion, label: "Con" })),
  ];
  if (rows.length === 0) return null;
  return (
    <ul aria-label="Pros and cons" className="flex flex-col gap-2 text-sm">
      {rows.map(({ label, text, quote, url, checkedAt }) => (
        <li key={`${label}${quote}${url}`} className="break-words">
          <span className="font-medium">{label}: </span>
          {text} <q className="text-muted">{quote}</q>{" "}
          <SourceChip kind="page" title={hostOf(url)} href={url} detail={checkedText(checkedAt)} />
        </li>
      ))}
    </ul>
  );
}

/** The product's "Watch price" control, from the page that owns the run. */
type WatchSlot = (product: ComparedProduct) => ReactNode;

function ProductActions({
  product,
  watchSlot,
}: {
  product: ComparedProduct;
  watchSlot: WatchSlot;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {watchSlot(product)}
      <OpenProductPage product={product} />
    </div>
  );
}

type CardProps = { product: ComparedProduct; isPick: boolean; watchSlot: WatchSlot };

function ProductCard({ product, isPick, watchSlot }: CardProps) {
  const { name, isWithinBudget } = product;
  return (
    <li className="flex min-w-0 shrink-0 basis-[85%] snap-start flex-col gap-2 rounded-md border border-border bg-surface p-4 lg:basis-auto">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 font-semibold break-words">{name}</h3>
        {isPick ? <Badge tone="success">Recommended</Badge> : null}
        {isWithinBudget === false ? <Badge>Over budget</Badge> : null}
      </div>
      <p className="text-sm">
        <span className="font-medium">{priceText(product)}</span>
        <span className="text-muted"> · {ratingText(product)}</span>
      </p>
      <Warnings product={product} />
      <Listings product={product} />
      <Opinions product={product} />
      <p className="text-xs text-muted">From external content</p>
      <ProductActions product={product} watchSlot={watchSlot} />
    </li>
  );
}

function LowestPriceSource({ price }: { price: ComparedProduct["lowestPrice"] }) {
  if (price === null) return null;
  const { store, url } = price;
  return (
    <div>
      <SourceChip kind="page" title={store} href={url} />
    </div>
  );
}

function ComparisonTable({ report }: { report: ShoppingReport }) {
  const { products, recommendation } = report;
  return (
    <div className="hidden overflow-x-auto rounded-md border border-border lg:block">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Products compared across stores</caption>
        <thead className="bg-surface-2 text-muted">
          <tr>
            {["Product", "Lowest price", "Rating", "Stock", "Review warnings"].map((heading) => (
              <th key={heading} scope="col" className="px-3 py-2 font-medium">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {products.map((product) => {
            const { key, name, lowestPrice, isInStock, isWithinBudget } = product;
            return (
              <tr key={key} className="border-t border-border align-top">
                <th scope="row" className="px-3 py-2 font-medium">
                  {name}
                  {key === recommendation?.key ? (
                    <span className="ml-2">
                      <Badge tone="success">Recommended</Badge>
                    </span>
                  ) : null}
                </th>
                <td className="px-3 py-2">
                  {priceText(product)}
                  {isWithinBudget === false ? (
                    <span className="text-muted"> (over budget)</span>
                  ) : null}
                  <LowestPriceSource price={lowestPrice} />
                </td>
                <td className="px-3 py-2">{ratingText(product)}</td>
                <td className="px-3 py-2">{isInStock ? "In stock" : "Not in stock"}</td>
                <td className="px-3 py-2">
                  <Warnings product={product} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Recommendation({ report, watchSlot }: { report: ShoppingReport; watchSlot: WatchSlot }) {
  const { recommendation, noRecommendation, products } = report;
  const pick = products.find(({ key }) => key === recommendation?.key);
  if (recommendation === null || pick === undefined) {
    return (
      <Card title="No recommendation">
        <p className="text-sm">{noRecommendation ?? "No product met every check."}</p>
      </Card>
    );
  }
  const { reasons } = recommendation;
  return (
    <Card
      title={`Recommended: ${pick.name}`}
      description={`${priceText(pick)} · ${ratingText(pick)}`}
      actions={<ProductActions product={pick} watchSlot={watchSlot} />}
    >
      <ul className="list-disc pl-5 text-sm break-words">
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">From external content</p>
    </Card>
  );
}

function NotRead({ report }: { report: ShoppingReport }) {
  const { skipped } = report;
  if (skipped.length === 0) return null;
  return (
    <Card title="Not read">
      <ul className="flex flex-col gap-1 text-sm">
        {skipped.map(({ url, reason }) => (
          <li key={url} className="break-words">
            <span className="font-medium">{hostOf(url)}</span>
            <span className="text-muted"> · {SKIP_TEXT[reason]}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ShoppingReportView(props: { report: ShoppingReport; watchSlot: WatchSlot }) {
  const { report, watchSlot } = props;
  const { products, recommendation } = report;
  const productsId = useId();
  return (
    <div className="flex flex-col gap-4">
      <Recommendation report={report} watchSlot={watchSlot} />
      <p className="text-sm text-muted">
        Sage compares and never buys. Open a product page to buy it yourself.
      </p>
      <ComparisonTable report={report} />
      <h2 id={productsId} className="text-lg font-semibold">
        Products and sources
      </h2>
      {products.length > 1 ? (
        <p className="-mt-2 text-sm text-muted lg:hidden">Swipe to see each product.</p>
      ) : null}
      {/* Swipeable cards on phones and tablets, a list beside the table on wide screens (13a). */}
      <ul
        aria-labelledby={productsId}
        // A scroll area must be reachable by keyboard to be scrolled without a pointer.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        className="relative -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 focus-visible:outline-2 focus-visible:outline-ring lg:mx-0 lg:snap-none lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0"
      >
        {products.map((product) => (
          <ProductCard
            key={product.key}
            product={product}
            isPick={product.key === recommendation?.key}
            watchSlot={watchSlot}
          />
        ))}
      </ul>
      <NotRead report={report} />
    </div>
  );
}
