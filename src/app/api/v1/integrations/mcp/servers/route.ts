/** Lists the owner's MCP servers with their tools, and adds a server after discovering its tools. */
import { ownerOf, recentOwnerOf } from "@/server/modules/access/endpoints";
import { addMcpServerResponse, listMcpServersResponse } from "@/server/modules/mcp/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listMcpServersResponse({ request, userId: await ownerOf(request) }),
);

export const POST = route(
  async (request) => await addMcpServerResponse({ request, userId: await recentOwnerOf(request) }),
);
