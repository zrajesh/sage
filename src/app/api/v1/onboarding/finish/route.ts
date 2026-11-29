/** Onboarding: finish. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { finishResponse } from "@/server/modules/onboarding/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route(
  async (request) => await finishResponse({ request, userId: await ownerOf(request) }),
);
