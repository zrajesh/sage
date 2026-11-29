/** Onboarding: notes. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { notesResponse } from "@/server/modules/onboarding/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route(
  async (request) => await notesResponse({ request, userId: await ownerOf(request) }),
);
