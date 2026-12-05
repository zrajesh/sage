/** Starts the provider's consent screen for connecting an account. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { startConnectResponse } from "@/server/modules/integrations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ provider: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await startConnectResponse({
        request,
        userId: await ownerOf(request),
        provider: (await params).provider,
      }),
  )(request);
