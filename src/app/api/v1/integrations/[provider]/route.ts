/** Disconnects: revokes access at the provider, then deletes the stored credentials. */
import { recentOwnerOf } from "@/server/modules/access/endpoints";
import { disconnectResponse } from "@/server/modules/integrations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ provider: string }> };

export const DELETE = (request: Request, { params }: Context) =>
  route(
    async () =>
      await disconnectResponse({
        request,
        userId: await recentOwnerOf(request),
        provider: (await params).provider,
      }),
  )(request);
