/** Reads, edits and deletes one automation. */
import { ownerOf } from "@/server/modules/access/endpoints";
import {
  deleteAutomationResponse,
  getAutomationResponse,
  updateAutomationResponse,
} from "@/server/modules/automations/endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = (request: Request, { params }: Context) =>
  route(
    async () =>
      await getAutomationResponse({ userId: await ownerOf(request), id: (await params).id }),
  )(request);

export const PATCH = (request: Request, { params }: Context) =>
  route(
    async () =>
      await updateAutomationResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);

export const DELETE = (request: Request, { params }: Context) =>
  route(
    async () =>
      await deleteAutomationResponse({
        request,
        userId: await ownerOf(request),
        id: (await params).id,
      }),
  )(request);
