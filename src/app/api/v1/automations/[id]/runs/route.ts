/** One automation's run history, newest first. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { listAutomationRunsResponse } from "@/server/modules/automations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await listAutomationRunsResponse({ userId: await ownerOf(request), id: (await params).id }),
  )(request);
