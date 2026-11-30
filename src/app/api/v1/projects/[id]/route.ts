/** Reads, edits and deletes one project. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  deleteProjectResponse,
  getProjectResponse,
  updateProjectResponse,
} from "@/server/modules/projects/endpoints";
import { projectTaskReader } from "@/server/modules/tasks/service";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await getProjectResponse({
        userId: await ownerOf(request),
        id: (await params).id,
        tasks: projectTaskReader,
      }),
  )(request);

export const PATCH = (request: Request, { params }: Context) =>
  route(
    async () =>
      await updateProjectResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);

export const DELETE = (request: Request, { params }: Context) =>
  route(
    async () =>
      await deleteProjectResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
