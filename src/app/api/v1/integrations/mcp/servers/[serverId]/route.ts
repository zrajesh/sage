/** Removes an MCP server, its sealed credential and its tools. */
import { recentOwnerOf } from "@/server/modules/access/endpoints";
import { removeMcpServerResponse } from "@/server/modules/mcp/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ serverId: string }> };

export const DELETE = (request: Request, { params }: Context) =>
  route(
    async () =>
      await removeMcpServerResponse({
        request,
        userId: await recentOwnerOf(request),
        serverId: (await params).serverId,
      }),
  )(request);
