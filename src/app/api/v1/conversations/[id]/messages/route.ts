/** Sends an owner message and streams Sage's reply. */
import { ownerOf } from "@/server/modules/access/endpoints";
import { sendMessageResponse } from "@/server/modules/chat/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const POST = (request: Request, { params }: Context) =>
  route(
    async () =>
      await sendMessageResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
