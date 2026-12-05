/** Finishes connecting: checks the state, stores the account and returns to the Integrations page. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { completeConnectResponse } from "@/server/modules/integrations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ provider: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await completeConnectResponse({
        request,
        userId: await ownerOf(request),
        provider: (await params).provider,
      }),
  )(request);
