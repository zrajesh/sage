/** Knowledge collections: list and create. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  createCollectionResponse,
  listCollectionsResponse,
} from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listCollectionsResponse({ request, userId: await ownerOf(request) }),
);

export const POST = route(
  async (request) => await createCollectionResponse({ request, userId: await ownerOf(request) }),
);
