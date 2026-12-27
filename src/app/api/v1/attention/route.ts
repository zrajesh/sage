/** Counts of what waits for the owner, for the shell's badges (design 03, ADR-182). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { attentionCountsResponse } from "@/server/modules/notifications/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(async (request) => await attentionCountsResponse(await ownerOf(request)));
