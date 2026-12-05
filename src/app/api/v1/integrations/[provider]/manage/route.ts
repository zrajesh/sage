/** The Manage sheet's data: each tool's permission and the provider's recent history. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { manageIntegrationResponse } from "@/server/modules/integrations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ provider: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await manageIntegrationResponse({
        request,
        userId: await ownerOf(request),
        provider: (await params).provider,
      }),
  )(request);
