/** Runs one automation now (Run now, Retry): the action happens for real, once. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { runAutomationNowResponse } from "@/server/modules/automations/endpoints";
import { route } from "@/server/platform/http/handler";
import { runAutomation } from "@/workflows/automation-run";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await runAutomationNowResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
        handler: runAutomation,
      }),
  )(request);
