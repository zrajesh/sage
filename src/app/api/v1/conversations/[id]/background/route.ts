/** Hands the chat's unanswered message to a background run (quota waiting). */
import { ownerOf } from "@/server/modules/access/endpoints";
import { backgroundReplyResponse } from "@/server/modules/chat/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await backgroundReplyResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
