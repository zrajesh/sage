/** Reads, edits and deletes one task. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  deleteTaskResponse,
  getTaskResponse,
  updateTaskResponse,
} from "@/server/modules/tasks/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () => await getTaskResponse({ userId: await ownerOf(request), id: (await params).id }),
  )(request);

export const PATCH = (request: Request, { params }: Context) =>
  route(
    async () =>
      await updateTaskResponse({ request, userId: await ownerOf(request), id: (await params).id }),
  )(request);

export const DELETE = (request: Request, { params }: Context) =>
  route(
    async () =>
      await deleteTaskResponse({ request, userId: await ownerOf(request), id: (await params).id }),
  )(request);
