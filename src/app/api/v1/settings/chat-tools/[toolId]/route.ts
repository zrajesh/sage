/** Changes one chat tool's mode: off, ask every time, or automatic. */
import { recentOwnerOf } from "@/server/modules/access/endpoints";
import { setChatToolModeResponse } from "@/server/modules/chat/tool-catalog";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ toolId: string }> };

export const PUT = (request: Request, { params }: Context) =>
  route(async () => {
    const { toolId } = await params;
    return await setChatToolModeResponse({ request, userId: await recentOwnerOf(request), toolId });
  })(request);
