/** Changes one tool's permission: off, ask every time, or automatic where allowed. */
import { recentOwnerOf } from "@/server/modules/access/endpoints";
import { setToolPermissionResponse } from "@/server/modules/integrations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ provider: string; toolId: string }> };

export const PUT = (request: Request, { params }: Context) =>
  route(async () => {
    const { provider, toolId } = await params;
    return await setToolPermissionResponse({
      request,
      userId: await recentOwnerOf(request),
      provider,
      toolId,
    });
  })(request);
