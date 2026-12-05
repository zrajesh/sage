/** Asks the provider whether access still works and records the health. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { checkHealthResponse } from "@/server/modules/integrations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ provider: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await checkHealthResponse({
        request,
        userId: await ownerOf(request),
        provider: (await params).provider,
      }),
  )(request);
