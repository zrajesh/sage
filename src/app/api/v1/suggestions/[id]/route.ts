/** Accepts, dismisses, mutes or unmutes one suggestion. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { decideSuggestionResponse } from "@/server/modules/suggestions/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const PATCH = (request: Request, { params }: Context) =>
  route(
    async () =>
      await decideSuggestionResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
