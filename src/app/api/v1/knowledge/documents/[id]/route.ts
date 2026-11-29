/** One knowledge document: read its status, move it to a collection, or delete it with its original. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  deleteDocumentResponse,
  documentResponse,
  moveDocumentResponse,
} from "@/server/modules/knowledge/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await documentResponse({ request, userId: await ownerOf(request), id: (await params).id }),
  )(request);

export const DELETE = (request: Request, { params }: Context) =>
  route(
    async () =>
      await deleteDocumentResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);

export const PATCH = (request: Request, { params }: Context) =>
  route(
    async () =>
      await moveDocumentResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
