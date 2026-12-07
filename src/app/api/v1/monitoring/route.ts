/** The monitoring summary: this week's stats, today's quota per route, the latest evaluation. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { monitoringSummaryResponse } from "@/server/modules/monitoring/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(async (request) =>
  monitoringSummaryResponse({ userId: await ownerOf(request) }),
);
