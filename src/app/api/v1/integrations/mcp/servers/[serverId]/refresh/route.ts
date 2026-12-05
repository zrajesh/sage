/** Discovers an MCP server's tools again; changed tools are switched off until reviewed. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { refreshMcpServerResponse } from "@/server/modules/mcp/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ serverId: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await refreshMcpServerResponse({
        request,
        userId: await ownerOf(request),
        serverId: (await params).serverId,
      }),
  )(request);
