/** Lists and adds memories. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { createMemoryResponse, listMemoriesResponse } from "@/server/modules/memory/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listMemoriesResponse({ request, userId: await ownerOf(request) }),
);

export const POST = route(
  async (request) => await createMemoryResponse({ request, userId: await ownerOf(request) }),
);
