/** Tests one automation: records the test and says what it would do. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { testRunAutomationResponse } from "@/server/modules/automations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await testRunAutomationResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
