/**
 * Postgres quota ledger on the quota_ledger table. Responsibility: durable, race-free reserve,
 * settle and release. Reservation is one conditional UPDATE, so concurrent callers can never
 * overshoot a limit. The `provider` column stores the route key and `model` stays empty; the
 * route table is the only place that knows how routes map to providers and models.
 * Public: createPostgresLedger(sql, now).
 */
import type { Sql } from "postgres";
import { uuidv7 } from "../db/ids";
import {
  effectiveLimits,
  windowEndOf,
  windowStartOf,
  type QuotaLedger,
  type Reservation,
} from "./quota-ledger";

const WINDOW_KIND = "day";

export function createPostgresLedger(sql: Sql, now: () => Date = () => new Date()): QuotaLedger {
  return {
    reserve: async ({ routeKey, limits, estimatedTokens, priority }) => {
      const windowStart = windowStartOf(now());
      const { requestsPerDay, tokensPerDay } = effectiveLimits(limits, priority);
      await sql`
        insert into quota_ledger (id, provider, model, window_kind, window_start)
        values (${uuidv7()}, ${routeKey}, '', ${WINDOW_KIND}, ${windowStart})
        on conflict do nothing`;
      const granted = await sql`
        update quota_ledger
        set requests_reserved = requests_reserved + 1,
            tokens_reserved = tokens_reserved + ${estimatedTokens}
        where provider = ${routeKey} and model = '' and window_kind = ${WINDOW_KIND}
          and window_start = ${windowStart}
          and requests_reserved + requests_used + 1 <= ${requestsPerDay}
          and tokens_reserved + tokens_used + ${estimatedTokens} <= ${tokensPerDay}
        returning id`;
      if (granted.length === 0) {
        return { resetAt: windowEndOf(windowStart) };
      }
      const reservation: Reservation = {
        routeKey,
        windowStart,
        requests: 1,
        tokens: estimatedTokens,
      };
      return { reservation };
    },
    settle: async ({ routeKey, windowStart, requests, tokens }, actualTokens) => {
      await sql`
        update quota_ledger
        set requests_reserved = requests_reserved - ${requests},
            tokens_reserved = tokens_reserved - ${tokens},
            requests_used = requests_used + ${requests},
            tokens_used = tokens_used + ${actualTokens}
        where provider = ${routeKey} and model = '' and window_kind = ${WINDOW_KIND}
          and window_start = ${windowStart}`;
    },
    release: async ({ routeKey, windowStart, requests, tokens }) => {
      await sql`
        update quota_ledger
        set requests_reserved = requests_reserved - ${requests},
            tokens_reserved = tokens_reserved - ${tokens}
        where provider = ${routeKey} and model = '' and window_kind = ${WINDOW_KIND}
          and window_start = ${windowStart}`;
    },
  };
}
