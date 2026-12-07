/**
 * Model router. Responsibility: pick an allowed route for a request, reserve quota, call the
 * provider, settle actual usage, and fall back on failure, never to a provider that is not
 * allowed for the request's data class (hard rule, covered by tests).
 * Public: createModelRouter(options) with generate(request, priority).
 * Outcomes are results, not exceptions: quota exhaustion and "no route" are expected.
 */
import { ProviderError, RateLimitError } from "../errors";
import { createCircuits, type Circuits } from "./circuits";
import { estimateTokens } from "./simulated-model";
import type { Priority, QuotaLedger } from "./quota-ledger";
import type { ModelRoute } from "./routes";
import type { ModelProvider, ModelRequest, ModelResult } from "./types";

export type RouteOutcome =
  | { status: "ok"; result: ModelResult; routeKey: string }
  | { status: "no_route"; reason: "secret_data" | "no_allowed_provider" | "context_too_large" }
  | { status: "quota_exhausted"; resetAt: Date }
  | { status: "failed"; lastError: ProviderError };

export type RouterOptions = {
  routes: readonly ModelRoute[];
  providers: ReadonlyMap<string, ModelProvider>;
  ledger: QuotaLedger;
  now?: () => Date;
  circuitSeconds?: number;
  /**
   * Orders the allowed candidates by measured quality, quota and latency (ADR-091). It receives
   * only routes already allowed for the request; anything else it returns is ignored.
   */
  rank?: (candidates: readonly ModelRoute[], request: ModelRequest) => Promise<ModelRoute[]>;
};

const DEFAULT_CIRCUIT_SECONDS = 60;

function inputEstimate(request: ModelRequest): number {
  return request.messages.reduce((sum, { content }) => sum + estimateTokens(content), 0);
}

/** Routes allowed for this request, by tier, data class and capability, in preference order. */
export function candidateRoutes(
  routes: readonly ModelRoute[],
  request: ModelRequest,
): ModelRoute[] {
  const { tier, dataClass, tools = [] } = request;
  const needsTools = tools.length > 0;
  return routes
    .filter((route) => route.tiers.includes(tier))
    .filter((route) => route.allowedClasses.includes(dataClass))
    .filter((route) => !needsTools || route.isToolCapable)
    .sort((first, second) => first.order - second.order);
}

type Attempt = {
  outcome: RouteOutcome | undefined;
  resetAt: Date | undefined;
  error: ProviderError | undefined;
};

const SKIPPED: Attempt = { outcome: undefined, resetAt: undefined, error: undefined };

type Context = Pick<RouterOptions, "providers" | "ledger"> & {
  circuits: Circuits;
  circuitSeconds: number;
};

function asProviderError(error: unknown): ProviderError {
  return error instanceof ProviderError
    ? error
    : new ProviderError("provider_error", "Unexpected provider failure", false);
}

async function attempt(
  context: Context,
  route: ModelRoute,
  call: { request: ModelRequest; priority: Priority },
): Promise<Attempt> {
  const { providers, ledger, circuits, circuitSeconds } = context;
  const { providerId, key, limits } = route;
  const { request, priority } = call;
  const provider = providers.get(providerId);
  if (provider === undefined || circuits.isOpen(key)) {
    return SKIPPED;
  }
  const estimatedTokens = inputEstimate(request) + request.maxOutputTokens;
  const reserved = await ledger.reserve({ routeKey: key, limits, estimatedTokens, priority });
  if ("resetAt" in reserved) {
    return { ...SKIPPED, resetAt: reserved.resetAt };
  }
  const { reservation } = reserved;
  try {
    const result = await provider.generate(request);
    const { inputTokens, outputTokens } = result.usage;
    await ledger.settle(reservation, inputTokens + outputTokens);
    return { ...SKIPPED, outcome: { status: "ok", result, routeKey: key } };
  } catch (error) {
    await ledger.release(reservation);
    const failure = asProviderError(error);
    const seconds = failure instanceof RateLimitError ? failure.retryAfterSeconds : circuitSeconds;
    circuits.open(key, seconds);
    return { ...SKIPPED, error: failure };
  }
}

function earlier(current: Date | undefined, candidate: Date | undefined): Date | undefined {
  if (candidate === undefined) {
    return current;
  }
  return current === undefined || candidate < current ? candidate : current;
}

/** The ranked routes that were allowed, each once; an allowed route the ranking dropped goes last. */
function onlyAllowed(ranked: readonly ModelRoute[], allowed: readonly ModelRoute[]): ModelRoute[] {
  const kept = allowed.filter((route) => ranked.includes(route));
  const order = [...new Set(ranked.filter((route) => kept.includes(route)))];
  return [...order, ...allowed.filter((route) => !order.includes(route))];
}

export function createModelRouter(options: RouterOptions) {
  const { routes, providers, ledger, now = () => new Date() } = options;
  const { circuitSeconds = DEFAULT_CIRCUIT_SECONDS, rank } = options;
  const context: Context = { providers, ledger, circuits: createCircuits(now), circuitSeconds };

  async function generate(
    request: ModelRequest,
    priority: Priority = "interactive",
  ): Promise<RouteOutcome> {
    if (request.dataClass === "secret") {
      return { status: "no_route", reason: "secret_data" };
    }
    const allowed = candidateRoutes(routes, request);
    if (allowed.length === 0) {
      return { status: "no_route", reason: "no_allowed_provider" };
    }
    const candidates =
      rank === undefined ? allowed : onlyAllowed(await rank(allowed, request), allowed);
    const needed = inputEstimate(request);
    const fitting = candidates.filter(({ maxInputTokens }) => needed <= maxInputTokens);
    if (fitting.length === 0) {
      return { status: "no_route", reason: "context_too_large" };
    }
    let earliestReset: Date | undefined;
    let lastError: ProviderError | undefined;
    for (const route of fitting) {
      const { outcome, resetAt, error } = await attempt(context, route, { request, priority });
      if (outcome !== undefined) {
        return outcome;
      }
      lastError = error ?? lastError;
      earliestReset = earlier(earliestReset, resetAt);
    }
    if (lastError !== undefined) {
      return { status: "failed", lastError };
    }
    return earliestReset === undefined
      ? { status: "no_route", reason: "no_allowed_provider" }
      : { status: "quota_exhausted", resetAt: earliestReset };
  }

  return { generate };
}
