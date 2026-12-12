/** Revokes one of the owner's other sessions. */
import { revokeSessionResponse } from "@/server/modules/access/sessions-endpoints";
import { route } from "@/server/platform/http/handler";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const DELETE = (request: Request, { params }: Context) =>
  route(async () => await revokeSessionResponse({ request, id: (await params).id }))(request);
