/**
 * Quota ledger contract and an in-memory implementation (architecture 04, section 4).
 * Responsibility: reserve estimated usage before a model call, then settle with actual usage or
 * release on failure, per route and UTC day. Background work cannot use the share of each daily
 * limit kept for interactive chat.
 * Public: QuotaLedger, Reservation, RouteLimits, createMemoryLedger(clock), windowStartOf(date).
 */
export type Priority = "interactive" | "background";

export type RouteLimits = { requestsPerDay: number; tokensPerDay: number };

export type Reservation = { routeKey: string; windowStart: Date; requests: number; tokens: number };

export type ReserveOutcome = { reservation: Reservation } | { resetAt: Date };

export type ReserveInput = {
  routeKey: string;
  limits: RouteLimits;
  estimatedTokens: number;
  priority: Priority;
};

export type QuotaLedger = {
  reserve(input: ReserveInput): Promise<ReserveOutcome>;
  /** Replaces the estimate with the actual tokens used. */
  settle(reservation: Reservation, actualTokens: number): Promise<void>;
  /** Gives the estimate back (failure before any tokens were spent). */
  release(reservation: Reservation): Promise<void>;
};

/** Share of every daily limit kept for interactive chat so background work cannot starve it. */
export const INTERACTIVE_RESERVE_SHARE = 0.3;

const DAY_MS = 86_400_000;

export function windowStartOf(date: Date): Date {
  return new Date(Math.floor(date.getTime() / DAY_MS) * DAY_MS);
}

export function windowEndOf(windowStart: Date): Date {
  return new Date(windowStart.getTime() + DAY_MS);
}

/** The limits a priority may spend against. */
export function effectiveLimits(limits: RouteLimits, priority: Priority): RouteLimits {
  const { requestsPerDay, tokensPerDay } = limits;
  const share = priority === "background" ? 1 - INTERACTIVE_RESERVE_SHARE : 1;
  return {
    requestsPerDay: Math.floor(requestsPerDay * share),
    tokensPerDay: Math.floor(tokensPerDay * share),
  };
}

type Counters = { requests: number; tokens: number };

export function createMemoryLedger(now: () => Date = () => new Date()): QuotaLedger {
  const counters = new Map<string, Counters>();
  const keyOf = (routeKey: string, windowStart: Date) => `${routeKey}@${windowStart.toISOString()}`;
  const countersFor = (routeKey: string, windowStart: Date): Counters => {
    const key = keyOf(routeKey, windowStart);
    const existing = counters.get(key) ?? { requests: 0, tokens: 0 };
    counters.set(key, existing);
    return existing;
  };

  return {
    reserve: ({ routeKey, limits, estimatedTokens, priority }) => {
      const windowStart = windowStartOf(now());
      const used = countersFor(routeKey, windowStart);
      const { requestsPerDay, tokensPerDay } = effectiveLimits(limits, priority);
      const { requests, tokens } = used;
      if (requests + 1 > requestsPerDay || tokens + estimatedTokens > tokensPerDay) {
        return Promise.resolve({ resetAt: windowEndOf(windowStart) });
      }
      used.requests = requests + 1;
      used.tokens = tokens + estimatedTokens;
      const reservation = { routeKey, windowStart, requests: 1, tokens: estimatedTokens };
      return Promise.resolve({ reservation });
    },
    settle: ({ routeKey, windowStart, tokens }, actualTokens) => {
      countersFor(routeKey, windowStart).tokens += actualTokens - tokens;
      return Promise.resolve();
    },
    release: ({ routeKey, windowStart, requests, tokens }) => {
      const used = countersFor(routeKey, windowStart);
      used.requests -= requests;
      used.tokens -= tokens;
      return Promise.resolve();
    },
  };
}
