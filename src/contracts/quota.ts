/**
 * Today's model quota for the shell's top bar ring and its popover (design 03 section 3, ADR-183).
 * Kept apart from the monitoring contracts so the shell's browser code loads only this.
 * Public: quotaTodaySchema, type QuotaToday.
 */
import * as z from "zod/mini";

const count = z.int().check(z.minimum(0));

const routeUseSchema = z.object({
  routeKey: z.string(),
  model: z.string(),
  requests: z.object({ used: count, limit: count }),
  tokens: z.object({ used: count, limit: count }),
});

export const quotaTodaySchema = z.object({
  /** The owner's IANA time zone, for the reset time. */
  timeZone: z.string().check(z.minLength(1)),
  /** When today's daily windows end (UTC midnight). */
  resetsAt: z.iso.datetime(),
  /**
   * Share of today's quota for chat replies already gone, 0 to 1: one less the most headroom left
   * on any route that serves the standard tier, since the router moves to a route with room.
   */
  replyShareUsed: z.number().check(z.gte(0), z.lte(1)),
  routes: z.array(routeUseSchema),
});
export type QuotaToday = z.infer<typeof quotaTodaySchema>;
