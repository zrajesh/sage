/** Onboarding: proposals. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { proposalsResponse } from "@/server/modules/onboarding/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route(
  async (request) => await proposalsResponse({ request, userId: await ownerOf(request) }),
);
