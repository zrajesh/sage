/** Reads one memory with its history, corrects it, or deletes it. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  deleteMemoryResponse,
  editMemoryResponse,
  memoryHistoryResponse,
} from "@/server/modules/memory/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await memoryHistoryResponse({ userId: await ownerOf(request), id: (await params).id }),
  )(request);

export const PATCH = (request: Request, { params }: Context) =>
  route(
    async () =>
      await editMemoryResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);

export const DELETE = (request: Request, { params }: Context) =>
  route(
    async () =>
      await deleteMemoryResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
