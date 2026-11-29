/** Lists and creates conversations. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  createConversationResponse,
  listConversationsResponse,
} from "@/server/modules/conversations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await listConversationsResponse({ request, userId: await ownerOf(request) }),
);

export const POST = route(
  async (request) => await createConversationResponse({ request, userId: await ownerOf(request) }),
);
