/** Reads, renames, archives and deletes one conversation. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  deleteConversationResponse,
  getConversationResponse,
  updateConversationResponse,
} from "@/server/modules/conversations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await getConversationResponse({ userId: await ownerOf(request), id: (await params).id }),
  )(request);

export const PATCH = (request: Request, { params }: Context) =>
  route(
    async () =>
      await updateConversationResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);

export const DELETE = (request: Request, { params }: Context) =>
  route(
    async () =>
      await deleteConversationResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
