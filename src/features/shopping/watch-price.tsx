"use client";
/**
 * Watch price (design 04 section 13a; SHOP-6, ADR-078). Responsibility: the `secondary sm` "Watch
 * price" button on a compared product with a checked price. Watching makes a daily automation that
 * tells the owner when the price drops; a watched product links to that automation instead.
 * Public: WatchPrice.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { ComparedProduct, PriceWatchSummary } from "@/contracts/shopping";
import { watchPrice } from "./api";

type Props = {
  runId: string;
  product: ComparedProduct;
  watch: PriceWatchSummary | undefined;
  /** Reloads the run; the button stays busy until the watch shows. */
  onWatched: () => Promise<void>;
};

/**
 * The button turns into a link once the watch exists, so focus moves to that link (it would
 * otherwise fall back to the page) and a toast says the price is watched.
 */
export function WatchPrice({ runId, product, watch, onWatched }: Props) {
  const toast = useToast();
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isJustWatched, setJustWatched] = useState(false);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const { key, name, lowestPrice } = product;
  const isWatched = watch !== undefined;
  useEffect(() => {
    if (isWatched && isJustWatched) linkRef.current?.focus();
  }, [isWatched, isJustWatched]);
  if (watch !== undefined) {
    const { automationId, isActive } = watch;
    return (
      <Link
        ref={linkRef}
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
    if (failure === null) {
      await onWatched();
      setJustWatched(true);
      toast({ title: `Watching the price of ${name}`, tone: "success" });
    }
    setBusy(false);
    setError(failure);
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
