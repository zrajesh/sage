/**
 * Simulated provider rate limits (PRD INT; ADR-122). Responsibility: let tests put a simulated
 * GitHub or Google API under a rate limit, as a real one answers with 429 (or 403) and a reset
 * time. While `limitedFor()` returns seconds, every call is refused with a RateLimitError that
 * carries them and nothing runs; once it returns undefined, calls work again.
 * Public: SimulatedRateLimit, withSimulatedRateLimit(api, limit).
 */
import { RateLimitError } from "./errors";

export type SimulatedRateLimit = {
  /** Seconds until the limit resets, or undefined when the API is not limited. */
  limitedFor: () => number | undefined;
};

/** The API with each method refusing while the limit holds; other properties are kept. */
export function withSimulatedRateLimit<T extends object>(api: T, limit: SimulatedRateLimit): T {
  const { limitedFor } = limit;
  return new Proxy(api, {
    get(target, property, receiver): unknown {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof value !== "function") {
        return value;
      }
      return (...args: unknown[]): unknown => {
        const seconds = limitedFor();
        if (seconds !== undefined) {
          return Promise.reject(new RateLimitError("Simulated rate limit", seconds));
        }
        return Reflect.apply(value, target, args);
      };
    },
  });
}
