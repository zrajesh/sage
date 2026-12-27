/** Suggestions for an empty chat (design 04 section 5). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { chatStartersResponse } from "@/server/modules/conversations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const GET = route(
  async (request) => await chatStartersResponse({ userId: await ownerOf(request) }),
);
