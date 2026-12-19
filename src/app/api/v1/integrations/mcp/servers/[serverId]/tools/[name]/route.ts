/** Records the owner's review of one MCP tool: approve the exact version shown, or switch it off. */
import { recentOwnerOf } from "@/server/modules/access/endpoints";
import { reviewMcpToolResponse } from "@/server/modules/mcp/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ serverId: string; name: string }> };

export const PUT = (request: Request, { params }: Context) =>
  route(async () => {
    const { serverId, name } = await params;
    return await reviewMcpToolResponse({
      request,
      userId: await recentOwnerOf(request),
      serverId,
      name,
    });
  })(request);
