"use client";
/**
 * Quota indicator for the top bar (design 03 section 3, ADR-183). Responsibility: a ring showing
 * how much of today's quota for chat replies is gone, amber from 70% and red from 90% (the quota
 * meter's thresholds), and a popover with each route's requests and tokens and the reset time.
 * Read when the shell mounts, on each navigation and when an overlay closes; nothing shows until
 * the first read succeeds, and a failed read keeps the last value. Public: QuotaRing.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { quotaTodaySchema, type QuotaToday } from "@/contracts/quota";
import { Popover } from "@/components/ui/popover";
import { quotaTone } from "@/components/ui/progress";
import { loadJson } from "./load-result";

const STROKES = { accent: "text-accent", warning: "text-warning", danger: "text-danger" } as const;
const FILLS = { accent: "bg-accent", warning: "bg-warning", danger: "bg-danger" } as const;

const RADIUS = 7;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const { DateTimeFormat, NumberFormat } = Intl;
const numbers = new NumberFormat("en-US");
const compact = new NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** A share as a whole percentage that never reads 100% before it is all gone. */
export function percentOf(share: number): number {
  const percent = Math.round(share * 100);
  return percent === 100 && share < 1 ? 99 : percent;
}

function resetTimeOf(resetsAt: string, timeZone: string): string {
  try {
    return new DateTimeFormat(undefined, { timeStyle: "short", timeZone }).format(
      new Date(resetsAt),
    );
  } catch {
    return new DateTimeFormat(undefined, { timeStyle: "short", timeZone: "UTC" }).format(
      new Date(resetsAt),
    );
  }
}

function useQuotaToday(isOverlayOpen: boolean): QuotaToday | null {
  const pathname = usePathname();
  const [quota, setQuota] = useState<QuotaToday | null>(null);
  useEffect(() => {
    if (isOverlayOpen) return;
    let isCurrent = true;
    void loadJson("/api/v1/quota", quotaTodaySchema).then((result) => {
      if (isCurrent && result.kind === "loaded") {
        const { value } = result;
        setQuota(value);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [pathname, isOverlayOpen]);
  return quota;
}

function Ring({ share }: { share: number }) {
  const tone = quotaTone(share, 1);
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="-rotate-90">
      <circle cx="9" cy="9" r={RADIUS} fill="none" strokeWidth="2.5" className="stroke-surface-3" />
      <circle
        cx="9"
        cy="9"
        r={RADIUS}
        fill="none"
        strokeWidth="2.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={CIRCUMFERENCE * (1 - Math.min(1, share))}
        className={share > 0 ? STROKES[tone] : "text-transparent"}
      />
    </svg>
  );
}

type Meter = { used: number; limit: number };

const shareOf = ({ used, limit }: Meter) => (limit <= 0 ? 1 : used / limit);

function meterText({ used, limit }: Meter, format: Intl.NumberFormat, unit: string): string {
  return `${format.format(used)} of ${format.format(limit)} ${unit}`;
}

function RouteRow({ route }: { route: QuotaToday["routes"][number] }) {
  const { routeKey, model, requests, tokens } = route;
  const shown = Math.min(1, Math.max(shareOf(requests), shareOf(tokens)));
  return (
    <li className="flex min-w-0 flex-col gap-1">
      <p className="flex min-w-0 items-baseline gap-2 text-sm">
        <span className="font-medium">{routeKey}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted">{model}</span>
        <span className="text-xs tabular-nums">{percentOf(shown)}%</span>
      </p>
      <div
        role="progressbar"
        aria-label={`${routeKey} quota used today`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percentOf(shown)}
        className="h-1 w-full overflow-hidden rounded-full bg-surface-3"
      >
        <div
          className={`h-full rounded-full ${FILLS[quotaTone(shown, 1)]}`}
          style={{ width: `${shown * 100}%` }}
        />
      </div>
      <p className="flex flex-col text-xs text-muted tabular-nums">
        <span>{meterText(requests, numbers, "requests")}</span>
        <span>{meterText(tokens, compact, "tokens")}</span>
      </p>
    </li>
  );
}

function QuotaDetails({ quota, onDone }: { quota: QuotaToday; onDone: () => void }) {
  const { replyShareUsed, resetsAt, timeZone, routes } = quota;
  return (
    <div className="flex flex-col gap-3 p-2">
      <div>
        <p className="text-sm font-medium">Model quota today</p>
        <p className="text-xs text-muted">
          {percentOf(replyShareUsed)}% of chat reply quota used · resets at{" "}
          {resetTimeOf(resetsAt, timeZone)}
        </p>
      </div>
      <ul className="flex max-h-[min(20rem,60vh)] flex-col gap-3 overflow-y-auto">
        {routes.map((route) => (
          <RouteRow key={route.routeKey} route={route} />
        ))}
      </ul>
      <Link
        href="/monitoring"
        onClick={onDone}
        className="focus-ring self-start rounded-sm text-sm text-accent underline-offset-2 hover:underline coarse:min-h-tap coarse:inline-flex coarse:items-center"
      >
        Open monitoring
      </Link>
    </div>
  );
}

export function QuotaRing({ isOverlayOpen }: { isOverlayOpen: boolean }) {
  const quota = useQuotaToday(isOverlayOpen);
  if (quota === null) return null;
  const { replyShareUsed } = quota;
  return (
    <Popover
      title="Model quota today"
      align="end"
      triggerLabel={`Model quota, ${percentOf(replyShareUsed)}% used today`}
      trigger={<Ring share={replyShareUsed} />}
      triggerClassName="focus-ring inline-flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-surface-2 coarse:size-tap"
    >
      {(close) => <QuotaDetails quota={quota} onDone={close} />}
    </Popover>
  );
}
