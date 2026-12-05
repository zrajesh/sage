/** Lists every integration with its account, scopes and health; never credentials. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listIntegrationsResponse } from "@/server/modules/integrations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listIntegrationsResponse({ request, userId: await ownerOf(request) }),
);
