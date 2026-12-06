"use client";
/**
 * Watch price (design 04 section 13a; SHOP-6, ADR-078). Responsibility: the `secondary sm` "Watch
 * price" button on a compared product with a checked price. Watching makes a daily automation that
 * tells the owner when the price drops; a watched product links to that automation instead.
 * Public: WatchPrice.
 */
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ComparedProduct, PriceWatchSummary } from "@/contracts/shopping";
import { watchPrice } from "./api";

type Props = {
  runId: string;
  product: ComparedProduct;
  watch: PriceWatchSummary | undefined;
  onWatched: () => void;
};

export function WatchPrice({ runId, product, watch, onWatched }: Props) {
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { key, name, lowestPrice } = product;
  if (watch !== undefined) {
    const { automationId, isActive } = watch;
    return (
      <Link
        href={`/automations/${automationId}`}
        aria-label={`${isActive ? "Watching price" : "Price watch paused"} for ${name}: open the automation`}
        className="inline-flex h-8 items-center rounded-sm px-2 text-sm font-medium text-accent hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:h-[44px]"
      >
        {isActive ? "Watching price" : "Price watch paused"}
      </Link>
    );
  }
  if (lowestPrice === null) return null;
  const start = async () => {
    setBusy(true);
    setError(null);
    const failure = await watchPrice(runId, key);
    setBusy(false);
    setError(failure);
    if (failure === null) onWatched();
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        loading={isBusy}
        aria-label={`Watch price of ${name}`}
        onClick={() => void start()}
      >
        Watch price
      </Button>
      {error === null ? null : (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
