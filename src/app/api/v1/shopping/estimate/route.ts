/** The search-credit and quota estimate for a shopping run, shown before starting. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { shoppingEstimateResponse } from "@/server/modules/shopping/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  route(async () => {
    await ownerOf(request);
    return shoppingEstimateResponse();
  })(request);
