/** Today's model quota for the top bar ring and its popover (design 03, ADR-183). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { quotaTodayResponse } from "@/server/modules/monitoring/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => quotaTodayResponse({ userId: await ownerOf(request) }));
