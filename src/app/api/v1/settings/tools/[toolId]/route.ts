/** Changes one sandbox or browser tool's mode: off, ask every time, or automatic where allowed. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { setSandboxToolModeResponse } from "@/server/modules/sandbox/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ toolId: string }> };

export const PUT = (request: Request, { params }: Context) =>
  route(async () => {
    const { toolId } = await params;
    return await setSandboxToolModeResponse({ request, userId: await ownerOf(request), toolId });
  })(request);
