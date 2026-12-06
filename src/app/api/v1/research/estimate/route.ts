/** The quota and duration estimate for a research depth, shown before starting (RSH-6). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { estimateResponse } from "@/server/modules/research/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => {
    await ownerOf(request);
    return estimateResponse({ request });
  })(request);
