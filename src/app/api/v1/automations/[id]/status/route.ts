/** Activates, pauses or resumes one automation. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { setAutomationStatusResponse } from "@/server/modules/automations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await setAutomationStatusResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
