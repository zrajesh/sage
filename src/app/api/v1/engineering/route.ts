/** Answers one engineering task about a chosen repository (ENG, ADR-070). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { engineeringResponse } from "@/server/modules/engineering/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

export const POST = route(
  async (request) => await engineeringResponse({ request, userId: await ownerOf(request) }),
);
